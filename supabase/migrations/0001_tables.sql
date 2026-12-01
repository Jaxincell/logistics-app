-- =====================================================================
-- LOGISTICS APP - PART 1: TABLES
-- Money is always stored in kobo (1 naira = 100 kobo) as whole numbers.
-- =====================================================================

-- ---------- Types ----------
create type user_role as enum ('admin', 'dispatcher', 'sender', 'rider');
create type vehicle_type as enum ('bike', 'tricycle', 'car', 'van');
create type rider_status as enum ('offline', 'available', 'busy', 'suspended');
create type package_size as enum ('small', 'medium', 'large', 'extra_large');
create type delivery_status as enum (
  'requested', 'assigned', 'heading_to_pickup', 'picked_up',
  'in_transit', 'delivered', 'failed', 'returned', 'cancelled'
);
create type delivery_source as enum ('app', 'admin', 'api', 'shopify', 'woocommerce', 'csv');
create type fee_payer as enum ('sender', 'recipient');
create type payment_status as enum ('unpaid', 'pending', 'paid', 'refunded');
create type payment_provider as enum ('paystack', 'flutterwave', 'wallet', 'cash');

-- ---------- People ----------
create table profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  role        user_role not null default 'sender',
  full_name   text not null default '',
  phone       text,
  email       text,
  avatar_url  text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index profiles_phone_key on profiles (phone) where phone is not null and phone <> '';

-- A sender is a business or person who sends packages. profile_id is empty for
-- phone / walk-in customers that a dispatcher creates on their behalf.
create table senders (
  id                      uuid primary key default gen_random_uuid(),
  profile_id              uuid unique references profiles (id) on delete set null,
  business_name           text,
  contact_name            text not null default '',
  contact_phone           text not null default '',
  default_pickup_address  text,
  default_pickup_lat      double precision,
  default_pickup_lng      double precision,
  cod_enabled             boolean not null default false,  -- may use pay-on-delivery
  notes                   text,
  created_at              timestamptz not null default now()
);

create table riders (
  id               uuid primary key default gen_random_uuid(),
  profile_id       uuid not null unique references profiles (id) on delete cascade,
  vehicle          vehicle_type not null default 'bike',
  plate_number     text,
  status           rider_status not null default 'offline',
  current_lat      double precision,
  current_lng      double precision,
  last_seen_at     timestamptz,
  id_verified      boolean not null default false,
  guarantor_name   text,
  guarantor_phone  text,
  notes            text,
  created_at       timestamptz not null default now()
);

-- Saved addresses for a user
create table addresses (
  id             uuid primary key default gen_random_uuid(),
  profile_id     uuid not null references profiles (id) on delete cascade,
  label          text not null default '',
  address        text not null,
  lat            double precision not null check (lat between -90 and 90),
  lng            double precision not null check (lng between -180 and 180),
  landmark       text,
  contact_name   text,
  contact_phone  text,
  created_at     timestamptz not null default now()
);

-- ---------- Settings and pricing ----------
-- Only one pricing rule can be active at a time.
create table pricing_rules (
  id                uuid primary key default gen_random_uuid(),
  name              text not null,
  is_active         boolean not null default true,
  base_fee_kobo     integer not null check (base_fee_kobo >= 0),
  per_km_kobo       integer not null check (per_km_kobo >= 0),
  min_fee_kobo      integer not null check (min_fee_kobo >= 0),
  road_factor       numeric(4, 2) not null default 1.30 check (road_factor >= 1),
  size_multipliers  jsonb not null default '{"small":1,"medium":1.25,"large":1.6,"extra_large":2.2}',
  fragile_fee_kobo  integer not null default 0 check (fragile_fee_kobo >= 0),
  created_at        timestamptz not null default now()
);
create unique index pricing_rules_one_active on pricing_rules ((true)) where is_active;

-- Keys that start with "public." can be read by every signed-in user.
create table app_settings (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);

-- ---------- Deliveries ----------
create sequence delivery_ref_seq start 1000;

create table deliveries (
  id                   uuid primary key default gen_random_uuid(),
  reference            text not null unique
                         default ('LG-' || lpad(nextval('delivery_ref_seq')::text, 6, '0')),
  tracking_token       text not null unique
                         default substr(replace(gen_random_uuid()::text, '-', ''), 1, 24),

  -- where the order came from (lets us plug in Shopify, API, CSV later)
  source               delivery_source not null default 'app',
  external_order_id    text,
  idempotency_key      text,

  sender_id            uuid references senders (id),
  created_by           uuid references profiles (id),
  status               delivery_status not null default 'requested',

  pickup_address       text not null,
  pickup_lat           double precision not null check (pickup_lat between -90 and 90),
  pickup_lng           double precision not null check (pickup_lng between -180 and 180),
  pickup_landmark      text,
  pickup_contact_name  text not null,
  pickup_contact_phone text not null,

  dropoff_address      text not null,
  dropoff_lat          double precision not null check (dropoff_lat between -90 and 90),
  dropoff_lng          double precision not null check (dropoff_lng between -180 and 180),
  dropoff_landmark     text,
  recipient_name       text not null,
  recipient_phone      text not null,

  package_description  text not null default '',
  package_size         package_size not null default 'small',
  package_weight_kg    numeric(6, 2) check (package_weight_kg is null or package_weight_kg >= 0),
  declared_value_kobo  integer not null default 0 check (declared_value_kobo >= 0),
  is_fragile           boolean not null default false,
  package_photo_url    text,
  notes                text,

  scheduled_for        timestamptz,
  distance_km          numeric(7, 2) not null default 0,
  delivery_fee_kobo    integer not null check (delivery_fee_kobo >= 0),
  fee_payer            fee_payer not null default 'sender',
  cod_amount_kobo      integer not null default 0 check (cod_amount_kobo >= 0),
  payment_status       payment_status not null default 'unpaid',

  rider_id             uuid references riders (id),
  assigned_at          timestamptz,
  picked_up_at         timestamptz,
  delivered_at         timestamptz,
  cancelled_at         timestamptz,
  failure_reason       text,
  cancel_reason        text,
  proof_photo_url      text,
  received_by          text,

  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create unique index deliveries_idempotency on deliveries (sender_id, idempotency_key)
  where idempotency_key is not null;
create unique index deliveries_external on deliveries (sender_id, source, external_order_id)
  where external_order_id is not null;
create index deliveries_status_idx on deliveries (status);
create index deliveries_rider_idx on deliveries (rider_id);
create index deliveries_sender_idx on deliveries (sender_id);
create index deliveries_created_idx on deliveries (created_at desc);

-- Pickup / delivery codes live apart from the delivery so riders can never read them.
create table delivery_secrets (
  delivery_id     uuid primary key references deliveries (id) on delete cascade,
  pickup_code     text not null default lpad((floor(random() * 10000))::int::text, 4, '0'),
  delivery_code   text not null default lpad((floor(random() * 10000))::int::text, 4, '0'),
  failed_attempts integer not null default 0
);

-- Full history of everything that happens to a delivery
create table delivery_events (
  id           bigint generated always as identity primary key,
  delivery_id  uuid not null references deliveries (id) on delete cascade,
  event_type   text not null default 'status',   -- created | status | assignment
  from_status  delivery_status,
  to_status    delivery_status,
  actor_id     uuid,
  actor_role   user_role,
  note         text,
  lat          double precision,
  lng          double precision,
  created_at   timestamptz not null default now()
);
create index delivery_events_delivery_idx on delivery_events (delivery_id, created_at);

create table rider_locations (
  id           bigint generated always as identity primary key,
  rider_id     uuid not null references riders (id) on delete cascade,
  delivery_id  uuid references deliveries (id) on delete set null,
  lat          double precision not null,
  lng          double precision not null,
  accuracy_m   real,
  recorded_at  timestamptz not null default now()
);
create index rider_locations_rider_idx on rider_locations (rider_id, recorded_at desc);

-- ---------- Money ----------
create table payments (
  id                 uuid primary key default gen_random_uuid(),
  delivery_id        uuid references deliveries (id),
  payer_profile_id   uuid references profiles (id),
  provider           payment_provider not null,
  provider_reference text unique,
  amount_kobo        integer not null check (amount_kobo >= 0),
  status             text not null default 'pending' check (status in ('pending', 'success', 'failed', 'refunded')),
  paid_at            timestamptz,
  raw                jsonb,
  created_at         timestamptz not null default now()
);

-- Cash the rider collects at the door, and whether it has been handed over to us
create table cod_collections (
  id                      uuid primary key default gen_random_uuid(),
  delivery_id             uuid not null unique references deliveries (id),
  rider_id                uuid not null references riders (id),
  expected_kobo           integer not null default 0 check (expected_kobo >= 0),
  collected_kobo          integer not null default 0 check (collected_kobo >= 0),
  collected_at            timestamptz not null default now(),
  remitted_kobo           integer not null default 0 check (remitted_kobo >= 0),
  remitted_at             timestamptz,
  credited_to_sender_at   timestamptz,
  notes                   text
);

create table rider_earnings (
  id           uuid primary key default gen_random_uuid(),
  delivery_id  uuid not null unique references deliveries (id),
  rider_id     uuid not null references riders (id),
  amount_kobo  integer not null check (amount_kobo >= 0),
  status       text not null default 'pending' check (status in ('pending', 'paid')),
  paid_at      timestamptz,
  created_at   timestamptz not null default now()
);
create index rider_earnings_rider_idx on rider_earnings (rider_id, created_at desc);
