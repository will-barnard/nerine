# nerine — Mission Control

Back office for [Nerine](https://www.nerinefloral.com), a Chicago floral studio. Phase 1 is a subscription
viewer and holiday reschedule planner fed by Squarespace order exports. Later phases add the Stripe storefront,
product management, the orders/jobs board and the designer's content tooling, all in this repo.

## Layout

```
backend/     Express API + Postgres (shared by every module)
  migrations/  numbered .sql, applied on boot, tracked in schema_migrations
  src/routes/  thin HTTP handlers
  src/services/ importer, subscription inference, schedule projection, auth
admin/       Vue 3 staff app (Mission Control) — the public service for now
docker-compose.yml, beachhead.json   Beachhead deploy
```

Plan for subdomains, one per audience rather than per module:

| Subdomain | Service | When |
|---|---|---|
| `admin.nerinefloral.com` | `admin` (Orders, Subscriptions, Products, Schedule…) | now |
| `www.nerinefloral.com` | `storefront` (Vue, Stripe checkout) | phase 2 |
| `design.nerinefloral.com` (optional) | designer/content suite, if it outgrows a section of `admin` | later |

All of them talk to the one `backend`, so there's one login, one database and one source of truth for orders.

## How subscriptions are worked out

The Squarespace export has no subscription records. Each billing cycle of "The Subscription" is just another
order. `backend/src/services/subscriptions.js` groups those orders by email and infers:

- **cadence**: median gap between recent charges on the current plan (customers do switch plans)
- **delivery day**: the day in the variant (`vase/friday/$100`), else the weekday their orders are usually fulfilled, else Thursday
- **status**: active if the last charge is recent for that cadence, judged against the export's newest order rather than today

Delivery = the first delivery-weekday after a charge, which matches 165 of the 262 fulfilled subscription orders
exactly and most of the rest within a day. Every inferred value reports where it came from, and staff can
override any of them per subscriber.

Holiday changes (`schedule_changes`) are keyed by subscriber + projected date. They're a planning record only.
**Nothing here changes billing in Squarespace or emails customers.**

## Run locally

```bash
# Postgres on localhost:5432 with a database called nerine
cd backend && npm install
SESSION_SECRET=$(openssl rand -base64 48) DB_PASSWORD=... npm run dev
npm run import -- ~/Downloads/orders.csv   # optional: seed from an export

cd ../admin && npm install && npm run dev   # http://localhost:5173, proxies /api → :3001
```

The first account created becomes admin. Add staff under Settings.

## Deploy (Beachhead)

Global env vars in the dashboard: `DB_PASSWORD`, `SESSION_SECRET` (32+ chars), and `SETUP_TOKEN` for the first
deploy so only you can create the admin account. Point the app's domain at `admin.nerinefloral.com`.
Postgres is a stateful service on the fixed volume `nerine-postgres`.

Order CSVs contain customer names, addresses and phone numbers: `*.csv` is gitignored. Keep it that way.
