-- =====================================================================
-- LOGISTICS APP - PART 3: WHO CAN SEE AND DO WHAT, PLUS STARTING SETTINGS
-- Rule of thumb: staff (admin, dispatcher) see everything, a sender sees only
-- their own deliveries, a rider sees only deliveries assigned to them.
-- Riders and senders change deliveries only through the actions in part 2.
-- =====================================================================

alter table profiles         enable row level security;
alter table senders          enable row level security;
alter table riders           enable row level security;
alter table addresses        enable row level security;
alter table pricing_rules    enable row level security;
alter table app_settings     enable row level security;
alter table deliveries       enable row level security;
alter table delivery_secrets enable row level security;
alter table delivery_events  enable row level security;
alter table rider_locations  enable row level security;
alter table payments         enable row level security;
alter table cod_collections  enable row level security;
alter table rider_earnings   enable row level security;

-- profiles
create policy profiles_select on profiles for select to authenticated
  using (id = auth.uid() or is_staff());
create policy profiles_update on profiles for update to authenticated
  using (id = auth.uid() or is_admin()) with check (id = auth.uid() or is_admin());

-- senders
create policy senders_select on senders for select to authenticated
  using (profile_id = auth.uid() or is_staff());
create policy senders_insert on senders for insert to authenticated
  with check (is_staff());
create policy senders_update on senders for update to authenticated
  using (profile_id = auth.uid() or is_staff()) with check (profile_id = auth.uid() or is_staff());

-- riders (a rider can read their own record; everything else goes through actions)
create policy riders_select on riders for select to authenticated
  using (profile_id = auth.uid() or is_staff());
create policy riders_staff_write on riders for all to authenticated
  using (is_staff()) with check (is_staff());

-- saved addresses
create policy addresses_own on addresses for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy addresses_staff_read on addresses for select to authenticated
  using (is_staff());

-- pricing and settings
create policy pricing_staff_read on pricing_rules for select to authenticated
  using (is_staff());
create policy pricing_admin_write on pricing_rules for all to authenticated
  using (is_admin()) with check (is_admin());
create policy settings_read on app_settings for select to authenticated
  using (is_staff() or key like 'public.%');
create policy settings_admin_write on app_settings for all to authenticated
  using (is_admin()) with check (is_admin());

-- deliveries: new ones come only from create_delivery(); only staff edit directly
create policy deliveries_select on deliveries for select to authenticated
  using (is_staff() or sender_id = my_sender_id() or rider_id = my_rider_id());
create policy deliveries_staff_update on deliveries for update to authenticated
  using (is_staff()) with check (is_staff());

-- codes: senders and staff only. Riders can never read them.
create policy secrets_staff on delivery_secrets for select to authenticated
  using (is_staff());
create policy secrets_sender on delivery_secrets for select to authenticated
  using (exists (select 1 from deliveries d
                  where d.id = delivery_secrets.delivery_id and d.sender_id = my_sender_id()));

-- history follows whoever can see the delivery
create policy events_select on delivery_events for select to authenticated
  using (exists (select 1 from deliveries d where d.id = delivery_events.delivery_id));

-- rider GPS trail
create policy locations_staff on rider_locations for select to authenticated
  using (is_staff());
create policy locations_own on rider_locations for select to authenticated
  using (rider_id = my_rider_id());

-- money
create policy payments_select on payments for select to authenticated
  using (is_staff() or payer_profile_id = auth.uid());
create policy payments_staff_write on payments for all to authenticated
  using (is_staff()) with check (is_staff());

create policy cod_staff on cod_collections for all to authenticated
  using (is_staff()) with check (is_staff());
create policy cod_rider on cod_collections for select to authenticated
  using (rider_id = my_rider_id());
create policy cod_sender on cod_collections for select to authenticated
  using (exists (select 1 from deliveries d
                  where d.id = cod_collections.delivery_id and d.sender_id = my_sender_id()));

create policy earnings_staff on rider_earnings for all to authenticated
  using (is_staff()) with check (is_staff());
create policy earnings_rider on rider_earnings for select to authenticated
  using (rider_id = my_rider_id());

-- ---------- Tighten database permissions ----------
-- Signed-out visitors get no table access at all (the tracking page uses get_tracking()).
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;

-- Functions: nobody can run anything unless it is listed below.
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function
  app_role(), is_staff(), is_admin(), my_rider_id(), my_sender_id()
  to authenticated;
grant execute on function
  quote_delivery(double precision, double precision, double precision, double precision, package_size, boolean),
  register_sender(text, text, text),
  create_delivery(jsonb),
  assign_rider(uuid, uuid),
  unassign_rider(uuid, text),
  cancel_delivery(uuid, text),
  reset_code_attempts(uuid),
  rider_advance(uuid, delivery_status, text, double precision, double precision),
  confirm_pickup(uuid, text, text),
  complete_delivery(uuid, text, text, integer, text),
  update_rider_location(double precision, double precision, real),
  set_rider_status(rider_status)
  to authenticated;
grant execute on function get_tracking(text) to anon, authenticated;

-- ---------- Live updates ----------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table deliveries, delivery_events, riders;
  end if;
end $$;

-- ---------- Starting settings (placeholders: change them in the admin dashboard) ----------
-- Prices below are only examples so the app works on day one.
insert into pricing_rules (name, base_fee_kobo, per_km_kobo, min_fee_kobo, road_factor, fragile_fee_kobo)
values ('Standard (placeholder)', 100000, 15000, 150000, 1.30, 50000);

insert into app_settings (key, value) values
  ('rider_pay', '{"mode":"percent_of_fee","value":70}'),
  ('public.company_name', '"Logistics"'),
  ('public.support_phone', '""');
