# Logistics App

A courier / delivery platform. Senders hand over a package, a rider picks it up and delivers it to the sender's customer.

## Parts

- **Admin dashboard** - dispatchers create deliveries, assign riders, manage pricing and payouts
- **Rider app** - installable web app for riders (job queue, pickup/delivery codes, photo proof, cash collected)
- **Sender app** - self-serve delivery requests, quotes, payment, history
- **Tracking page** - link sent to the recipient with live status
- **Backend** - Supabase (database, login, storage, live updates, server functions)

## Rules for this repository

- Never commit passwords or secret keys. Keys live in Supabase and Vercel settings, not in code.
- The Supabase `service_role` key must never appear in any file here.

## Status

**Stage 1 - database (done, tested).** Everything lives in `supabase/`:

| File | What it is |
|---|---|
| `supabase/setup.sql` | The whole database in one file. Run once in the Supabase SQL Editor. |
| `supabase/make_admin.sql` | Turns your own login into the admin. Run after setup. |
| `supabase/migrations/` | The same setup split into 3 readable parts (tables, rules and actions, access and defaults). |
| `supabase/tests/run-tests.mjs` | 84 automated checks of the delivery flow and access rules. |

### What the database does

- **Status rulebook:** `requested → assigned → heading_to_pickup → picked_up → in_transit → delivered`, with `failed`, `returned` and `cancelled` exits. Steps cannot be skipped and finished deliveries cannot be reopened.
- **Server-side pricing** from an editable rule (base + per km + size multiplier + fragile fee, minimum fee). Placeholder numbers are included; change them in the admin dashboard.
- **Codes:** a pickup code (sender gives to rider) and a delivery code (recipient reads out). Riders can never read them; five wrong tries lock the delivery until dispatch resets it.
- **Roles:** admin, dispatcher, sender, rider. Senders see only their own deliveries, riders only their assigned jobs.
- **Cash on delivery:** records expected vs collected cash and whether it has been handed over.
- **Rider earnings:** recorded per delivery (placeholder 70% of the fee, editable in settings).
- **History:** every status change is logged with who, when and where.
- **Public tracking:** `get_tracking(token)` returns one delivery's progress to anyone holding the secret link.
- **Ready for integrations:** each delivery records its `source`, `external_order_id` and an idempotency key.

### Actions the apps will call

`register_sender`, `quote_delivery`, `create_delivery`, `assign_rider`, `unassign_rider`, `cancel_delivery`, `reset_code_attempts`, `rider_advance`, `confirm_pickup`, `complete_delivery`, `update_rider_location`, `set_rider_status`, `get_tracking`.

**Stage 2 - admin dashboard (done, tested).** Lives in `apps/admin/` (React, Vite, Tailwind, Supabase).

- Sign in for admins and dispatchers (customer accounts are refused)
- Live deliveries board with lanes, search and quick rider assignment
- Book a delivery for a phone / walk-in customer: map pins, live price, who pays, cash on delivery
- Delivery detail: route map, rider position, history, codes, assign / reassign / remove rider, cancel, failed, send out again
- Riders: add, edit, suspend. People: roles, names, switch accounts off (admins)
- Cash and pay: cash held by riders, mark handed over, mark paid to sender, rider pay
- Settings (admins): prices, rider pay, company details

Setup: copy `apps/admin/.env.example` to `.env`, fill in the two Supabase values, then `npm install` and `npm run dev`. On Vercel set the project's Root Directory to `apps/admin` and add the same two values as Environment Variables.

Tested end to end with a headless browser against the real `setup.sql` (46 checks, plus the 84 database checks).

### Next stages

1. Rider app (installable web app)
2. Pilot with real riders
3. Recipient tracking page, sender app, payments, wallet and payouts, integrations

### Notes for later changes

New database functions are locked by default (nobody can run them) until they are granted explicitly, as done at the end of `0003_security_and_defaults.sql`.
