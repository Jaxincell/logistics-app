import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';

const dir = '/home/claude/logistics-app/supabase/migrations/';
const db = new PGlite();

// ---- stand-ins for the parts of Supabase that exist before our setup runs ----
await db.exec(`
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text, phone text,
  raw_user_meta_data jsonb default '{}'::jsonb
);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
create publication supabase_realtime;
`);

// ---- run the real setup, exactly as the SQL editor would (one script) ----
const setup = ['0001_tables.sql', '0002_logic.sql', '0003_security_and_defaults.sql']
  .map((f) => fs.readFileSync(dir + f, 'utf8')).join('\n');
await db.exec(setup);

// ---- tiny test helpers ----
let pass = 0, fail = 0;
const ok = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra); }
};
async function as(role, uid = null) {
  await db.exec(`reset role; select set_config('request.jwt.claim.sub', '${uid ?? ''}', false); ${role === 'postgres' ? '' : 'set role ' + role + ';'}`);
}
const q = async (sql, params) => (await db.query(sql, params)).rows;
async function err(sql, params) {
  try { await db.query(sql, params); return null; } catch (e) { return String(e.message); }
}
const expectErr = async (name, sql, params, re) => {
  const m = await err(sql, params);
  ok(name, m !== null && (!re || re.test(m)), `got: ${m}`);
};

const U = {
  admin: '00000000-0000-0000-0000-0000000000a1',
  disp:  '00000000-0000-0000-0000-0000000000a2',
  s1:    '00000000-0000-0000-0000-0000000000b1',
  s2:    '00000000-0000-0000-0000-0000000000b2',
  r1:    '00000000-0000-0000-0000-0000000000c1',
  r2:    '00000000-0000-0000-0000-0000000000c2',
};

console.log('\n== Signup and roles ==');
await as('postgres');
for (const [k, id] of Object.entries(U)) {
  await db.query(`insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)`,
    [id, `${k}@test.dev`, JSON.stringify({ full_name: `User ${k}` })]);
}
ok('every signup got a profile', (await q('select count(*)::int c from profiles'))[0].c === 6);
ok('everyone starts as sender', (await q(`select count(*)::int c from profiles where role='sender'`))[0].c === 6);
await db.query(`update profiles set role='admin' where id=$1`, [U.admin]);
await db.query(`update profiles set role='dispatcher' where id=$1`, [U.disp]);
await db.query(`update profiles set role='rider', full_name='Musa Ibrahim', phone='+2348000000001' where id=$1`, [U.r1]);
await db.query(`update profiles set role='rider' where id=$1`, [U.r2]);
await db.query(`insert into riders (profile_id, vehicle, plate_number) values ($1,'bike','LAG-111'), ($2,'bike','LAG-222')`, [U.r1, U.r2]);
const R1 = (await q('select id from riders where profile_id=$1', [U.r1]))[0].id;
const R2 = (await q('select id from riders where profile_id=$1', [U.r2]))[0].id;

await as('authenticated', U.s1);
await expectErr('sender cannot make themselves admin', `update profiles set role='admin' where id=$1`, [U.s1], /Only an admin/);
await expectErr('sender cannot reactivate/deactivate themselves', `update profiles set is_active=false where id=$1`, [U.s1], /Only an admin/);
ok('sender can edit own name', (await db.query(`update profiles set full_name='Ada' where id=$1 returning id`, [U.s1])).rows.length === 1);
ok('sender cannot edit someone else', (await db.query(`update profiles set full_name='x' where id=$1 returning id`, [U.s2])).rows.length === 0);
ok('sender sees only own profile', (await q('select * from profiles')).length === 1);
const reg1 = (await q(`select * from register_sender('Ada Stores', 'Ada Boutique', '+2348011111111')`))[0];
ok('register_sender works', reg1.business_name === 'Ada Boutique');
await expectErr('sender cannot change own COD permission', `update senders set cod_enabled=true where profile_id=$1`, [U.s1], /Only staff/);
await as('authenticated', U.s2);
await q(`select * from register_sender('Bola', null, '+2348022222222')`);
await as('authenticated', U.r1);
await expectErr('rider cannot register as sender', `select * from register_sender('x')`, [], /Only sender accounts/);

console.log('\n== Pricing ==');
const P = { plat: 6.6018, plng: 3.3515, dlat: 6.4698, dlng: 3.5852 };
const hav = (a, b, c, d) => {
  const r = (x) => x * Math.PI / 180;
  const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
};
const dist = Math.round(hav(P.plat, P.plng, P.dlat, P.dlng) * 1.3 * 100) / 100;
const expFee = (size, frag) => {
  const m = { small: 1, medium: 1.25, large: 1.6, extra_large: 2.2 }[size];
  let raw = (100000 + 15000 * dist) * m + (frag ? 50000 : 0);
  raw = Math.max(raw, 150000);
  return Math.round(raw / 5000) * 5000;
};
await as('authenticated', U.s1);
let qt = (await q(`select * from quote_delivery($1,$2,$3,$4,'small',false)`, [P.plat, P.plng, P.dlat, P.dlng]))[0];
ok(`distance matches independent calc (${qt.distance_km} km)`, Math.abs(Number(qt.distance_km) - dist) < 0.02, JSON.stringify(qt));
ok(`small fee matches (${qt.fee_kobo})`, qt.fee_kobo === expFee('small', false));
qt = (await q(`select * from quote_delivery($1,$2,$3,$4,'large',true)`, [P.plat, P.plng, P.dlat, P.dlng]))[0];
ok(`large+fragile fee matches (${qt.fee_kobo})`, qt.fee_kobo === expFee('large', true));
const near = (await q(`select * from quote_delivery(6.6,3.35,6.6001,3.3501,'small',false)`))[0];
ok('very short trip still pays the minimum fee', near.fee_kobo === 150000, JSON.stringify(near));

console.log('\n== Creating deliveries ==');
const base = {
  pickup_address: '12 Allen Ave, Ikeja', pickup_lat: P.plat, pickup_lng: P.plng,
  pickup_contact_name: 'Ada', pickup_contact_phone: '+2348011111111',
  dropoff_address: '5 Admiralty Way, Lekki', dropoff_lat: P.dlat, dropoff_lng: P.dlng,
  recipient_name: 'Chidi Okeke', recipient_phone: '+2348033333333',
  package_description: 'Red heels, size 38', package_size: 'small',
};
const create = async (p) => (await q('select * from create_delivery($1::jsonb)', [JSON.stringify(p)]))[0];
const d1 = await create({ ...base, idempotency_key: 'order-1', fee_override_kobo: 1 });
ok('delivery created with reference', /^LG-\d{6}$/.test(d1.reference), d1.reference);
ok('price is worked out by the server (override ignored for senders)', d1.delivery_fee_kobo === expFee('small', false), String(d1.delivery_fee_kobo));
ok('new delivery starts as requested', d1.status === 'requested');
const d1b = await create({ ...base, idempotency_key: 'order-1' });
ok('same idempotency key returns the same delivery', d1b.id === d1.id);
await expectErr('missing field rejected', 'select * from create_delivery($1::jsonb)', [JSON.stringify({ ...base, recipient_phone: '' })], /Missing field/);
await expectErr('COD refused when not enabled', 'select * from create_delivery($1::jsonb)', [JSON.stringify({ ...base, cod_amount_kobo: 500000 })], /not enabled/);

console.log('\n== Who can see what ==');
ok('sender1 sees own delivery', (await q('select id from deliveries')).length === 1);
const sec = await q('select * from delivery_secrets');
ok('sender1 can read the codes of own delivery', sec.length === 1 && /^\d{4}$/.test(sec[0].pickup_code));
const codes = (await (async () => { await as('postgres'); return q('select * from delivery_secrets where delivery_id=$1', [d1.id]); })())[0];
await as('authenticated', U.s2);
ok('sender2 cannot see sender1 deliveries', (await q('select id from deliveries')).length === 0);
ok('sender2 cannot see sender1 codes', (await q('select * from delivery_secrets')).length === 0);
ok('sender2 cannot see sender1 history', (await q('select * from delivery_events')).length === 0);
await as('authenticated', U.s1);
ok('sender cannot change delivery directly', (await db.query(`update deliveries set status='delivered' where id=$1 returning id`, [d1.id])).rows.length === 0);
await expectErr('sender cannot insert deliveries directly', `insert into deliveries (pickup_address,pickup_lat,pickup_lng,pickup_contact_name,pickup_contact_phone,dropoff_address,dropoff_lat,dropoff_lng,recipient_name,recipient_phone,delivery_fee_kobo) values ('a',1,1,'a','a','b',1,1,'b','b',0)`, [], /row-level security/);
await expectErr('sender cannot assign riders', 'select * from assign_rider($1,$2)', [d1.id, R1], /Staff only/);
await as('authenticated', U.r1);
ok('rider cannot see unassigned delivery', (await q('select id from deliveries')).length === 0);

console.log('\n== Dispatcher assigns, rider works the job ==');
await as('authenticated', U.disp);
ok('dispatcher sees everything', (await q('select id from deliveries')).length === 1);
await as('postgres');
await db.query(`update riders set status='suspended' where id=$1`, [R2]);
await as('authenticated', U.disp);
await expectErr('cannot assign a suspended rider', 'select * from assign_rider($1,$2)', [d1.id, R2], /suspended/);
let d = (await q('select * from assign_rider($1,$2)', [d1.id, R1]))[0];
ok('assigned', d.status === 'assigned' && d.rider_id === R1 && d.assigned_at);

await as('authenticated', U.r2);
await expectErr('other rider cannot touch the job', `select * from rider_advance($1,'heading_to_pickup')`, [d1.id], /not assigned to you/);
await as('authenticated', U.r1);
ok('assigned rider sees the job', (await q('select id from deliveries')).length === 1);
ok('rider cannot read codes', (await q('select * from delivery_secrets')).length === 0);
ok('rider cannot update delivery directly', (await db.query(`update deliveries set status='delivered' where id=$1 returning id`, [d1.id])).rows.length === 0);
await expectErr('rider cannot skip straight to delivered via the advance action', `select * from rider_advance($1,'delivered')`, [d1.id], /dedicated action/);
await expectErr('rider cannot complete before pickup', `select * from complete_delivery($1,'0000')`, [d1.id], /Cannot complete/);

await q('select * from set_rider_status($1)', ['available']);
await q('select * from update_rider_location(6.6, 3.35, 12.5)');
d = (await q(`select * from rider_advance($1,'heading_to_pickup',null,6.6,3.35)`, [d1.id]))[0];
ok('heading to pickup', d.status === 'heading_to_pickup');
let r = (await q('select confirm_pickup($1,$2) r', [d1.id, codes.pickup_code === '9999' ? '0001' : '9999']))[0].r;
ok('wrong pickup code refused, 4 tries left', r.ok === false && r.attempts_left === 4, JSON.stringify(r));
r = (await q('select confirm_pickup($1,$2,$3) r', [d1.id, codes.pickup_code, 'https://img/pickup.jpg']))[0].r;
ok('correct pickup code accepted', r.ok === true && r.delivery.status === 'picked_up');
ok('pickup photo saved', r.delivery.package_photo_url === 'https://img/pickup.jpg');
d = (await q(`select * from rider_advance($1,'in_transit')`, [d1.id]))[0];
ok('in transit', d.status === 'in_transit');
await q('select * from update_rider_location(6.55, 3.45)');
const wrong = codes.delivery_code === '1234' ? '4321' : '1234';
r = (await q('select complete_delivery($1,$2) r', [d1.id, wrong]))[0].r;
ok('wrong delivery code refused', r.ok === false);
r = (await q('select complete_delivery($1,$2,$3,0,$4) r', [d1.id, codes.delivery_code, 'https://img/proof.jpg', 'Chidi']))[0].r;
ok('correct delivery code completes the delivery', r.ok === true && r.delivery.status === 'delivered' && r.delivery.delivered_at);
const earn = await q('select * from rider_earnings');
ok(`rider earned 70% of fee (${earn[0]?.amount_kobo})`, earn.length === 1 && earn[0].amount_kobo === Math.round(d1.delivery_fee_kobo * 0.7));
ok('no cash record for a prepaid delivery', (await q('select * from cod_collections')).length === 0);

console.log('\n== Locations, history, final states ==');
await as('postgres');
const evs = await q(`select event_type, to_status from delivery_events where delivery_id=$1 order by id`, [d1.id]);
const seq = evs.map((e) => e.to_status).join(' > ');
ok(`history is complete (${seq})`, seq === 'requested > assigned > heading_to_pickup > picked_up > in_transit > delivered', seq);
const locs = await q('select delivery_id from rider_locations order by id');
ok('location trail saved, tied to the active delivery', locs.length === 2 && locs[1].delivery_id === d1.id);
const rr = (await q('select current_lat from riders where id=$1', [R1]))[0];
ok('rider current position updated', Number(rr.current_lat) === 6.55);
await as('authenticated', U.disp);
await expectErr('finished delivery cannot be reopened', `update deliveries set status='in_transit' where id=$1`, [d1.id], /Invalid status change/);
await as('authenticated', U.s1);
await expectErr('sender cannot update rider location', 'select update_rider_location(1,1)', [], /Only riders/);

console.log('\n== Pay on delivery (dispatcher books for a phone customer) ==');
await as('postgres');
const sid = (await q('select id from senders where profile_id=$1', [U.s1]))[0].id;
await as('authenticated', U.disp);
const d2 = await create({ ...base, sender_id: sid, cod_amount_kobo: 500000, fee_payer: 'recipient', fee_override_kobo: 200000 });
ok('staff can book for a sender and set the fee', d2.delivery_fee_kobo === 200000 && d2.source === 'admin' && d2.sender_id === sid);
await q('select * from assign_rider($1,$2)', [d2.id, R1]);
await as('postgres');
const codes2 = (await q('select * from delivery_secrets where delivery_id=$1', [d2.id]))[0];
await as('authenticated', U.r1);
await q('select confirm_pickup($1,$2)', [d2.id, codes2.pickup_code]);
r = (await q('select complete_delivery($1,$2,null,700000) r', [d2.id, codes2.delivery_code]))[0].r;
ok('delivered straight from picked_up', r.ok === true && r.delivery.status === 'delivered');
const cod = (await q('select * from cod_collections where delivery_id=$1', [d2.id]))[0];
ok('cash record: expected = goods + fee, collected = what rider entered', cod.expected_kobo === 700000 && cod.collected_kobo === 700000, JSON.stringify(cod));
await as('authenticated', U.s1);
ok('sender can see cash status of own delivery', (await q('select * from cod_collections')).length === 1);
ok('sender cannot see rider earnings', (await q('select * from rider_earnings')).length === 0);
await as('authenticated', U.r1);
ok('rider sees own earnings only', (await q('select * from rider_earnings')).length === 2);
await as('authenticated', U.s2);
ok('other sender cannot see the cash records', (await q('select * from cod_collections')).length === 0);

console.log('\n== Lock-out after wrong codes, decline, cancel ==');
await as('authenticated', U.s1);
const d3 = await create({ ...base, idempotency_key: 'order-3' });
const sec3 = (await q('select * from delivery_secrets where delivery_id=$1', [d3.id]))[0];
await as('authenticated', U.disp);
await q('select * from assign_rider($1,$2)', [d3.id, R1]);
await as('authenticated', U.r1);
const bad = sec3.pickup_code === '0000' ? '1111' : '0000';
for (let i = 0; i < 5; i++) await q('select confirm_pickup($1,$2)', [d3.id, bad]);
await expectErr('6th try is locked out', 'select confirm_pickup($1,$2)', [d3.id, sec3.pickup_code], /Too many wrong codes/);
await as('authenticated', U.disp);
await q('select reset_code_attempts($1)', [d3.id]);
await as('authenticated', U.r1);
r = (await q('select confirm_pickup($1,$2) r', [d3.id, sec3.pickup_code]))[0].r;
ok('dispatcher reset unlocks it', r.ok === true);

await as('authenticated', U.s1);
await expectErr('sender cannot cancel after pickup', 'select * from cancel_delivery($1,$2)', [d3.id, 'changed mind'], /too late/i);
const d4 = await create({ ...base, idempotency_key: 'order-4' });
await as('authenticated', U.s2);
await expectErr('other sender cannot cancel it', 'select * from cancel_delivery($1,$2)', [d4.id, 'x'], /not your delivery/);
await as('authenticated', U.s1);
d = (await q('select * from cancel_delivery($1,$2)', [d4.id, 'Customer changed mind']))[0];
ok('sender can cancel before pickup', d.status === 'cancelled' && d.cancelled_at && d.cancel_reason === 'Customer changed mind');

await as('authenticated', U.s1);
const d5 = await create({ ...base, idempotency_key: 'order-5' });
await as('authenticated', U.disp);
await q('select * from assign_rider($1,$2)', [d5.id, R1]);
await as('authenticated', U.r1);
await expectErr('declining needs a reason', `select * from rider_advance($1,'requested')`, [d5.id], /reason is required/);
d = (await q(`select * from rider_advance($1,'requested','Bike broke down')`, [d5.id]))[0];
ok('rider can give the job back, it returns to the queue', d.status === 'requested' && d.rider_id === null);

console.log('\n== Public tracking page ==');
await as('authenticated', U.disp);
await q('select * from assign_rider($1,$2)', [d5.id, R1]);
await as('postgres');
const tok5 = (await q('select tracking_token from deliveries where id=$1', [d5.id]))[0].tracking_token;
const tokDone = (await q('select tracking_token from deliveries where id=$1', [d1.id]))[0].tracking_token;
await as('anon');
let t = (await q('select get_tracking($1) t', [tok5]))[0].t;
ok('anon can open an active tracking link', t && t.status === 'assigned' && t.reference === d5.reference);
ok('recipient sees the delivery code and the rider first name', /^\d{4}$/.test(t.delivery_code) && t.rider.first_name === 'Musa');
ok('rider position hidden until the package is picked up', t.rider.lat === null);
ok('pickup code is never exposed', !JSON.stringify(t).includes('pickup_code'));
t = (await q('select get_tracking($1) t', [tokDone]))[0].t;
ok('finished delivery: no code, no rider, shows delivered', t.status === 'delivered' && t.delivery_code === null && t.rider === null);
ok('timeline is included', Array.isArray(t.timeline) && t.timeline[t.timeline.length - 1].status === 'delivered');
ok('bad token returns nothing', (await q(`select get_tracking('nope') t`))[0].t === null);
ok('guessed token returns nothing', (await q(`select get_tracking('0123456789abcdef01234567') t`))[0].t === null);
await expectErr('anon cannot read deliveries table', 'select * from deliveries', [], /permission denied/);
await expectErr('anon cannot create deliveries', `select * from create_delivery('{}'::jsonb)`, [], /permission denied/);
await expectErr('anon cannot read codes', 'select * from delivery_secrets', [], /permission denied/);

console.log('\n== Admin-only settings ==');
await as('authenticated', U.disp);
ok('dispatcher can read pricing', (await q('select * from pricing_rules')).length === 1);
ok('dispatcher cannot change pricing', (await db.query(`update pricing_rules set base_fee_kobo=1 returning id`)).rows.length === 0);
await as('authenticated', U.s1);
ok('sender cannot read pricing rules', (await q('select * from pricing_rules')).length === 0);
ok('sender can read public settings only', (await q('select key from app_settings')).every((x) => x.key.startsWith('public.')));
await as('authenticated', U.admin);
ok('admin can change pricing', (await db.query(`update pricing_rules set base_fee_kobo=120000 returning id`)).rows.length === 1);
await expectErr('only one active pricing rule allowed', `insert into pricing_rules (name, base_fee_kobo, per_km_kobo, min_fee_kobo) values ('dup',1,1,1)`, [], /duplicate key/);
ok('admin can promote a user', (await db.query(`update profiles set role='dispatcher' where id=$1 returning id`, [U.s2])).rows.length === 1);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
