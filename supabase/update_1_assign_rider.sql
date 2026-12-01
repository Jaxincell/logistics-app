-- UPDATE 1: tidier delivery history when a rider is assigned.
-- You already ran setup.sql. Run THIS ONE extra file once in the SQL Editor (New query -> paste -> Run).
-- It replaces one function and keeps all your data and permissions.

-- Dispatcher picks a rider.
create or replace function assign_rider(p_delivery uuid, p_rider uuid) returns deliveries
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
