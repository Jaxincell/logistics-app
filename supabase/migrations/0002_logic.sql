-- =====================================================================
-- LOGISTICS APP - PART 2: RULES AND ACTIONS
-- Helpers, automatic behaviours (triggers) and the actions the apps call.
-- =====================================================================

-- ---------- Who is the signed-in user? ----------
create function app_role() returns user_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and is_active
$$;

create function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app_role() in ('admin', 'dispatcher'), false)
$$;

create function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(app_role() = 'admin', false)
$$;

create function my_rider_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from riders where profile_id = auth.uid()
$$;

create function my_sender_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from senders where profile_id = auth.uid()
$$;

-- ---------- Automatic behaviours ----------
create function set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_updated before update on profiles
  for each row execute function set_updated_at();
create trigger deliveries_updated before update on deliveries
  for each row execute function set_updated_at();

-- Every new login gets a profile. Everyone starts as a plain sender;
-- only an admin can promote someone to rider, dispatcher or admin.
create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (id, phone, email, full_name)
  values (
    new.id,
    nullif(new.phone, ''),
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', '')
  );
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function handle_new_user();

-- Stop people editing their own role or switching themselves back on.
-- (Changes made from the Supabase dashboard / server have no signed-in user and are allowed.)
create function profiles_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_admin() then
    if new.role is distinct from old.role or new.is_active is distinct from old.is_active then
      raise exception 'Only an admin can change roles or deactivate accounts';
    end if;
  end if;
  return new;
end $$;

create trigger profiles_guard_trg before update on profiles
  for each row execute function profiles_guard();

create function senders_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not is_staff() then
    if new.cod_enabled is distinct from old.cod_enabled
       or new.profile_id is distinct from old.profile_id
       or new.notes is distinct from old.notes then
      raise exception 'Only staff can change these sender settings';
    end if;
  end if;
  return new;
end $$;

create trigger senders_guard_trg before update on senders
  for each row execute function senders_guard();

-- The delivery status rulebook. Nobody, including a rider's phone, can skip steps.
create function deliveries_guard() returns trigger
language plpgsql as $$
declare
  ok boolean;
begin
  if new.status is distinct from old.status then
    ok := case old.status
      when 'requested'         then new.status in ('assigned', 'cancelled')
      when 'assigned'          then new.status in ('heading_to_pickup', 'picked_up', 'requested', 'cancelled')
      when 'heading_to_pickup' then new.status in ('picked_up', 'requested', 'cancelled')
      when 'picked_up'         then new.status in ('in_transit', 'delivered', 'failed', 'returned')
      when 'in_transit'        then new.status in ('delivered', 'failed')
      when 'failed'            then new.status in ('in_transit', 'returned', 'requested', 'cancelled')
      else false                                  -- delivered, returned, cancelled are final
    end;
    if not ok then
      raise exception 'Invalid status change: % -> %', old.status, new.status
        using errcode = 'check_violation';
    end if;

    if new.status = 'requested' then
      new.rider_id := null;
      new.assigned_at := null;
    elsif new.status in ('assigned', 'heading_to_pickup', 'picked_up', 'in_transit', 'delivered')
          and new.rider_id is null then
      raise exception 'A rider must be assigned first' using errcode = 'check_violation';
    end if;

    if new.status = 'assigned'   then new.assigned_at  := now(); end if;
    if new.status = 'picked_up'  then new.picked_up_at := now(); end if;
    if new.status = 'delivered'  then new.delivered_at := now(); end if;
    if new.status = 'cancelled'  then new.cancelled_at := now(); end if;
  end if;
  return new;
end $$;

create trigger deliveries_guard_trg before update on deliveries
  for each row execute function deliveries_guard();

-- New delivery: create its secret codes and the first history entry.
create function deliveries_after_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into delivery_secrets (delivery_id) values (new.id);
  insert into delivery_events (delivery_id, event_type, to_status, actor_id, actor_role)
  values (new.id, 'created', new.status, auth.uid(), app_role());
  return new;
end $$;

create trigger deliveries_after_insert_trg after insert on deliveries
  for each row execute function deliveries_after_insert();

-- Every status change is written to the history, with the note / GPS spot that went with it.
create function deliveries_after_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_note text := nullif(current_setting('app.event_note', true), '');
  v_lat  text := nullif(current_setting('app.event_lat', true), '');
  v_lng  text := nullif(current_setting('app.event_lng', true), '');
begin
  if new.status is distinct from old.status then
    insert into delivery_events (delivery_id, event_type, from_status, to_status, actor_id, actor_role, note, lat, lng)
    values (new.id, 'status', old.status, new.status, auth.uid(), app_role(), v_note, v_lat::double precision, v_lng::double precision);
    perform set_config('app.event_note', '', true);
    perform set_config('app.event_lat', '', true);
    perform set_config('app.event_lng', '', true);
  end if;
  return new;
end $$;

create trigger deliveries_after_update_trg after update on deliveries
  for each row execute function deliveries_after_update();

-- ---------- Pricing ----------
create function haversine_km(lat1 double precision, lng1 double precision,
                             lat2 double precision, lng2 double precision)
returns numeric language sql immutable as $$
  select (2 * 6371 * asin(least(1::double precision, sqrt(
      power(sin(radians(lat2 - lat1) / 2), 2) +
      cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ))))::numeric
$$;

-- Price for a trip, from the active pricing rule. Rounded to the nearest 50 naira.
create function quote_delivery(
  p_pickup_lat double precision, p_pickup_lng double precision,
  p_drop_lat double precision, p_drop_lng double precision,
  p_size package_size default 'small', p_fragile boolean default false
) returns table (distance_km numeric, fee_kobo integer)
language plpgsql stable security definer set search_path = public as $$
declare
  r    pricing_rules;
  d    numeric;
  mult numeric;
  raw  numeric;
begin
  select * into r from pricing_rules where is_active limit 1;
  if not found then
    raise exception 'No active pricing rule. Ask an admin to set one up.';
  end if;
  d := round(haversine_km(p_pickup_lat, p_pickup_lng, p_drop_lat, p_drop_lng) * r.road_factor, 2);
  mult := coalesce((r.size_multipliers ->> p_size::text)::numeric, 1);
  raw := (r.base_fee_kobo + r.per_km_kobo * d) * mult;
  if p_fragile then raw := raw + r.fragile_fee_kobo; end if;
  raw := greatest(raw, r.min_fee_kobo);
  distance_km := d;
  fee_kobo := (round(raw / 5000) * 5000)::integer;
  return next;
end $$;

-- ---------- Actions: senders and dispatchers ----------

-- A sender fills in their details once after signing up.
create function register_sender(p_full_name text, p_business_name text default null, p_phone text default null)
returns senders
language plpgsql security definer set search_path = public as $$
declare
  s senders;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if app_role() is distinct from 'sender' then
    raise exception 'Only sender accounts can do this';
  end if;
  update profiles
     set full_name = coalesce(nullif(btrim(p_full_name), ''), full_name),
         phone = coalesce(nullif(btrim(p_phone), ''), phone)
   where id = auth.uid();
  insert into senders (profile_id, business_name, contact_name, contact_phone)
  values (auth.uid(), nullif(btrim(p_business_name), ''), coalesce(btrim(p_full_name), ''), coalesce(btrim(p_phone), ''))
  on conflict (profile_id) do update
    set business_name = excluded.business_name,
        contact_name = excluded.contact_name,
        contact_phone = excluded.contact_phone
  returning * into s;
  return s;
end $$;

-- Create a delivery. The price is always worked out here, never trusted from the app.
-- Staff may pass sender_id (to book for a phone customer) and fee_override_kobo.
create function create_delivery(p jsonb) returns deliveries
language plpgsql security definer set search_path = public as $$
declare
  v_staff    boolean := is_staff();
  v_sender   uuid;
  v_existing deliveries;
  v_q        record;
  v_fee      integer;
  v_size     package_size := coalesce(nullif(p ->> 'package_size', ''), 'small')::package_size;
  v_fragile  boolean := coalesce((p ->> 'is_fragile')::boolean, false);
  v_cod      integer := coalesce(nullif(p ->> 'cod_amount_kobo', '')::integer, 0);
  v_source   delivery_source;
  v_key      text := nullif(p ->> 'idempotency_key', '');
  v_row      deliveries;
  k          text;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if not v_staff and app_role() is distinct from 'sender' then
    raise exception 'Only senders or staff can create deliveries';
  end if;

  foreach k in array array[
    'pickup_address', 'pickup_lat', 'pickup_lng', 'pickup_contact_name', 'pickup_contact_phone',
    'dropoff_address', 'dropoff_lat', 'dropoff_lng', 'recipient_name', 'recipient_phone'
  ] loop
    if coalesce(p ->> k, '') = '' then
      raise exception 'Missing field: %', k;
    end if;
  end loop;

  if v_staff then
    v_sender := nullif(p ->> 'sender_id', '')::uuid;
    v_source := coalesce(nullif(p ->> 'source', ''), 'admin')::delivery_source;
  else
    v_sender := my_sender_id();
    if v_sender is null then
      raise exception 'Finish setting up your sender account first';
    end if;
    v_source := 'app';
    if v_cod > 0 and not (select cod_enabled from senders where id = v_sender) then
      raise exception 'Pay-on-delivery is not enabled for your account';
    end if;
  end if;

  -- Sending the same request twice returns the original instead of creating a duplicate.
  if v_key is not null and v_sender is not null then
    select * into v_existing from deliveries where sender_id = v_sender and idempotency_key = v_key;
    if found then return v_existing; end if;
  end if;

  select * into v_q from quote_delivery(
    (p ->> 'pickup_lat')::double precision, (p ->> 'pickup_lng')::double precision,
    (p ->> 'dropoff_lat')::double precision, (p ->> 'dropoff_lng')::double precision,
    v_size, v_fragile);
  v_fee := v_q.fee_kobo;
  if v_staff and nullif(p ->> 'fee_override_kobo', '') is not null then
    v_fee := (p ->> 'fee_override_kobo')::integer;
  end if;

  insert into deliveries (
    source, external_order_id, idempotency_key, sender_id, created_by,
    pickup_address, pickup_lat, pickup_lng, pickup_landmark, pickup_contact_name, pickup_contact_phone,
    dropoff_address, dropoff_lat, dropoff_lng, dropoff_landmark, recipient_name, recipient_phone,
    package_description, package_size, package_weight_kg, declared_value_kobo, is_fragile,
    package_photo_url, notes, scheduled_for, distance_km, delivery_fee_kobo, fee_payer, cod_amount_kobo
  ) values (
    v_source, nullif(p ->> 'external_order_id', ''), v_key, v_sender, auth.uid(),
    p ->> 'pickup_address', (p ->> 'pickup_lat')::double precision, (p ->> 'pickup_lng')::double precision,
    nullif(p ->> 'pickup_landmark', ''), p ->> 'pickup_contact_name', p ->> 'pickup_contact_phone',
    p ->> 'dropoff_address', (p ->> 'dropoff_lat')::double precision, (p ->> 'dropoff_lng')::double precision,
    nullif(p ->> 'dropoff_landmark', ''), p ->> 'recipient_name', p ->> 'recipient_phone',
    coalesce(p ->> 'package_description', ''), v_size, nullif(p ->> 'package_weight_kg', '')::numeric,
    coalesce(nullif(p ->> 'declared_value_kobo', '')::integer, 0), v_fragile,
    nullif(p ->> 'package_photo_url', ''), nullif(p ->> 'notes', ''),
    nullif(p ->> 'scheduled_for', '')::timestamptz, v_q.distance_km, v_fee,
    coalesce(nullif(p ->> 'fee_payer', ''), 'sender')::fee_payer, v_cod
  ) returning * into v_row;
  return v_row;
end $$;

-- Dispatcher picks a rider.
create function assign_rider(p_delivery uuid, p_rider uuid) returns deliveries
language plpgsql security definer set search_path = public as $$
declare
  d     deliveries;
  r     riders;
  rname text;
begin
  if not is_staff() then raise exception 'Staff only'; end if;
  select * into d from deliveries where id = p_delivery for update;
  if not found then raise exception 'Delivery not found'; end if;
  if d.status not in ('requested', 'assigned') then
    raise exception 'Cannot assign a rider when the delivery is %', d.status;
  end if;
  select * into r from riders where id = p_rider;
  if not found then raise exception 'Rider not found'; end if;
  if r.status = 'suspended' then raise exception 'This rider is suspended'; end if;
  select full_name into rname from profiles where id = r.profile_id;

  if d.status = 'requested' then
    -- first assignment: the status entry in the history carries the rider's name
    perform set_config('app.event_note', 'Assigned to ' || coalesce(nullif(rname, ''), 'rider'), true);
    update deliveries set rider_id = p_rider, status = 'assigned' where id = p_delivery returning * into d;
  else
    -- changing rider on an already assigned delivery: status stays the same, so log it separately
    update deliveries set rider_id = p_rider where id = p_delivery returning * into d;
    insert into delivery_events (delivery_id, event_type, to_status, actor_id, actor_role, note)
    values (d.id, 'assignment', d.status, auth.uid(), app_role(), 'Reassigned to ' || coalesce(nullif(rname, ''), 'rider'));
  end if;
  return d;
end $$;

create function unassign_rider(p_delivery uuid, p_note text default null) returns deliveries
language plpgsql security definer set search_path = public as $$
declare
  d deliveries;
begin
  if not is_staff() then raise exception 'Staff only'; end if;
  perform set_config('app.event_note', coalesce(p_note, 'Rider removed'), true);
  update deliveries set status = 'requested' where id = p_delivery returning * into d;
  if not found then raise exception 'Delivery not found'; end if;
  return d;
end $$;

create function cancel_delivery(p_delivery uuid, p_reason text default null) returns deliveries
language plpgsql security definer set search_path = public as $$
declare
  d deliveries;
begin
  select * into d from deliveries where id = p_delivery for update;
  if not found then raise exception 'Delivery not found'; end if;
  if not is_staff() then
    if d.sender_id is null or d.sender_id is distinct from my_sender_id() then
      raise exception 'This is not your delivery';
    end if;
    if d.status not in ('requested', 'assigned') then
      raise exception 'It is too late to cancel: the rider already has the package. Contact dispatch.';
    end if;
  end if;
  perform set_config('app.event_note', coalesce(p_reason, ''), true);
  update deliveries set status = 'cancelled', cancel_reason = p_reason where id = d.id returning * into d;
  return d;
end $$;

create function reset_code_attempts(p_delivery uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'Staff only'; end if;
  update delivery_secrets set failed_attempts = 0 where delivery_id = p_delivery;
end $$;

-- ---------- Actions: riders ----------

-- Internal: load a delivery and make sure the caller is its rider (or staff).
create function _load_delivery_for_rider(p_delivery uuid) returns deliveries
language plpgsql security definer set search_path = public as $$
declare
  d deliveries;
begin
  select * into d from deliveries where id = p_delivery for update;
  if not found then raise exception 'Delivery not found'; end if;
  if not is_staff() and (d.rider_id is null or d.rider_id is distinct from my_rider_id()) then
    raise exception 'This delivery is not assigned to you';
  end if;
  return d;
end $$;

-- Internal: check a pickup / delivery code. Returns -1 when correct, otherwise the number of
-- tries left. Five wrong tries lock the delivery until dispatch resets it.
create function _check_code(p_delivery uuid, p_kind text, p_code text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  s  delivery_secrets;
  ok boolean;
begin
  select * into s from delivery_secrets where delivery_id = p_delivery for update;
  if not found then raise exception 'Codes not found for this delivery'; end if;
  if s.failed_attempts >= 5 then
    raise exception 'Too many wrong codes. Ask dispatch to reset this delivery.';
  end if;
  ok := case p_kind when 'pickup' then s.pickup_code = btrim(coalesce(p_code, ''))
                    else s.delivery_code = btrim(coalesce(p_code, '')) end;
  if ok then
    update delivery_secrets set failed_attempts = 0 where delivery_id = p_delivery;
    return -1;
  end if;
  update delivery_secrets set failed_attempts = failed_attempts + 1 where delivery_id = p_delivery;
  return 4 - s.failed_attempts;
end $$;

-- Rider: on the way to pickup, start the trip, report a failed delivery, or give the job back.
create function rider_advance(
  p_delivery uuid, p_status delivery_status, p_note text default null,
  p_lat double precision default null, p_lng double precision default null
) returns deliveries
language plpgsql security definer set search_path = public as $$
declare
  d deliveries;
begin
  d := _load_delivery_for_rider(p_delivery);
  if p_status not in ('heading_to_pickup', 'in_transit', 'failed', 'requested') then
    raise exception 'Use the dedicated action for %', p_status;
  end if;
  if p_status in ('failed', 'requested') and coalesce(btrim(p_note), '') = '' then
    raise exception 'A reason is required';
  end if;
  perform set_config('app.event_note', coalesce(p_note, ''), true);
  perform set_config('app.event_lat', coalesce(p_lat::text, ''), true);
  perform set_config('app.event_lng', coalesce(p_lng::text, ''), true);
  update deliveries
     set status = p_status,
         failure_reason = case when p_status = 'failed' then p_note else failure_reason end
   where id = d.id returning * into d;
  return d;
end $$;

-- Rider: package collected. Needs the pickup code from the sender.
create function confirm_pickup(p_delivery uuid, p_code text, p_photo_url text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d      deliveries;
  v_left integer;
begin
  d := _load_delivery_for_rider(p_delivery);
  if d.status not in ('assigned', 'heading_to_pickup') then
    raise exception 'Pickup cannot be confirmed when the delivery is %', d.status;
  end if;
  v_left := _check_code(d.id, 'pickup', p_code);
  if v_left >= 0 then
    return jsonb_build_object('ok', false, 'error', 'wrong_code', 'attempts_left', v_left);
  end if;
  update deliveries
     set status = 'picked_up', package_photo_url = coalesce(p_photo_url, package_photo_url)
   where id = d.id returning * into d;
  return jsonb_build_object('ok', true, 'delivery', to_jsonb(d));
end $$;

-- Rider: package handed over. Needs the delivery code the recipient reads out.
create function complete_delivery(
  p_delivery uuid, p_code text, p_photo_url text default null,
  p_cod_collected_kobo integer default 0, p_received_by text default null
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  d          deliveries;
  v_left     integer;
  v_expected integer;
  v_rate     jsonb;
  v_earn     integer;
begin
  d := _load_delivery_for_rider(p_delivery);
  if d.status not in ('picked_up', 'in_transit') then
    raise exception 'Cannot complete when the delivery is %', d.status;
  end if;
  if coalesce(p_cod_collected_kobo, 0) < 0 then raise exception 'Collected amount cannot be negative'; end if;

  v_left := _check_code(d.id, 'delivery', p_code);
  if v_left >= 0 then
    return jsonb_build_object('ok', false, 'error', 'wrong_code', 'attempts_left', v_left);
  end if;

  update deliveries
     set status = 'delivered', proof_photo_url = p_photo_url, received_by = p_received_by
   where id = d.id returning * into d;

  -- Cash due at the door = the goods money, plus our fee if the recipient pays it.
  v_expected := d.cod_amount_kobo + case when d.fee_payer = 'recipient' then d.delivery_fee_kobo else 0 end;
  if v_expected > 0 or coalesce(p_cod_collected_kobo, 0) > 0 then
    insert into cod_collections (delivery_id, rider_id, expected_kobo, collected_kobo)
    values (d.id, d.rider_id, v_expected, coalesce(p_cod_collected_kobo, 0));
  end if;

  -- Rider pay comes from the 'rider_pay' setting (placeholder: 70% of the fee; edit in admin).
  select value into v_rate from app_settings where key = 'rider_pay';
  v_earn := case coalesce(v_rate ->> 'mode', 'percent_of_fee')
    when 'flat' then coalesce((v_rate ->> 'value')::integer, 0)
    else round(d.delivery_fee_kobo * coalesce((v_rate ->> 'value')::numeric, 70) / 100)::integer
  end;
  insert into rider_earnings (delivery_id, rider_id, amount_kobo) values (d.id, d.rider_id, v_earn);

  return jsonb_build_object('ok', true, 'delivery', to_jsonb(d));
end $$;

-- Rider app reports its position every few seconds while working.
create function update_rider_location(p_lat double precision, p_lng double precision, p_accuracy real default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_rider uuid := my_rider_id();
begin
  if v_rider is null then raise exception 'Only riders can do this'; end if;
  if p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'Invalid location';
  end if;
  update riders set current_lat = p_lat, current_lng = p_lng, last_seen_at = now() where id = v_rider;
  insert into rider_locations (rider_id, delivery_id, lat, lng, accuracy_m)
  values (
    v_rider,
    (select id from deliveries
      where rider_id = v_rider and status in ('heading_to_pickup', 'picked_up', 'in_transit')
      order by updated_at desc limit 1),
    p_lat, p_lng, p_accuracy
  );
end $$;

-- Rider goes online / offline.
create function set_rider_status(p_status rider_status) returns riders
language plpgsql security definer set search_path = public as $$
declare
  v_rider uuid := my_rider_id();
  r       riders;
begin
  if v_rider is null then raise exception 'Only riders can do this'; end if;
  if p_status not in ('offline', 'available') then raise exception 'You can only go online or offline'; end if;
  update riders set status = p_status where id = v_rider and status <> 'suspended' returning * into r;
  if not found then raise exception 'Your account is suspended. Contact dispatch.'; end if;
  return r;
end $$;

-- ---------- Public tracking page ----------
-- Anyone holding the secret tracking link can see one delivery's progress, nothing else.
create function get_tracking(p_token text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  d       deliveries;
  r       riders;
  rp      profiles;
  v_code  text;
  v_final boolean;
begin
  if p_token is null or length(p_token) < 16 then return null; end if;
  select * into d from deliveries where tracking_token = p_token;
  if not found then return null; end if;

  v_final := d.status in ('delivered', 'returned', 'cancelled');
  if d.rider_id is not null then
    select * into r from riders where id = d.rider_id;
    select * into rp from profiles where id = r.profile_id;
  end if;
  if not v_final then
    select delivery_code into v_code from delivery_secrets where delivery_id = d.id;
  end if;

  return jsonb_build_object(
    'reference', d.reference,
    'status', d.status,
    'pickup_address', d.pickup_address,
    'dropoff_address', d.dropoff_address,
    'dropoff_lat', d.dropoff_lat,
    'dropoff_lng', d.dropoff_lng,
    'recipient_name', d.recipient_name,
    'delivery_code', v_code,
    'cod_due_kobo', case when v_final then 0
                         else d.cod_amount_kobo + case when d.fee_payer = 'recipient' then d.delivery_fee_kobo else 0 end end,
    'delivered_at', d.delivered_at,
    'rider', case when d.rider_id is null or v_final then null else jsonb_build_object(
        'first_name', split_part(coalesce(rp.full_name, ''), ' ', 1),
        'phone', rp.phone,
        'vehicle', r.vehicle,
        'plate_number', r.plate_number,
        'lat', case when d.status in ('picked_up', 'in_transit') then r.current_lat end,
        'lng', case when d.status in ('picked_up', 'in_transit') then r.current_lng end,
        'last_seen_at', r.last_seen_at) end,
    'timeline', coalesce((
        select jsonb_agg(jsonb_build_object('status', e.to_status, 'at', e.created_at) order by e.created_at, e.id)
          from delivery_events e
         where e.delivery_id = d.id and e.event_type in ('created', 'status')), '[]'::jsonb)
  );
end $$;
