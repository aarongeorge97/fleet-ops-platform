# fleet-ops-platform

An API and Postgres schema for running a multi-tenant delivery network: vendors with many store locations, fleets with vehicles and drivers, customers, orders, routing, a financial ledger, vehicle telemetry, real-time events, and a schema for AI agents that work the same data.

Node 20+ (Express, `pg`, `ws`) on PostgreSQL with PostGIS and pgvector. **All seed data is synthetic.** Every company, person, address, email and phone number in `database/seeds/` is fictional.

## What is in it

| Area | Where | Notes |
|------|-------|-------|
| Schema | `database/migrations/001–012` | Identity hierarchy, customers, products and inventory, orders, routing, ledger, telemetry, row-level security, materialized views, event stream, AI-agent tables |
| Roles | `009_rls_policies.sql`, `server/middleware/auth.js` | `SUPER_ADMIN`, `VENDOR_ADMIN`, `FLEET_OWNER`, `DISPATCHER`, `DRIVER`, enforced in the database with RLS and again at the API with `requireRole` |
| API | `server/routes/` | auth, vendors, customers, orders, routes, drivers, analytics, integrations, plus `/api/health`, `/api/dashboard`, `/api/docs` |
| Real-time | `server/index.js` | WebSocket stream (`ws`) |
| Integrations | `server/integrations/` | Routific (route optimisation), Verizon Connect (telematics), Airtable, Google Sheets |

## Run it

```bash
createdb fleetops                       # needs PostGIS and pgvector installed
cp .env.example .env                    # set JWT_SECRET
npm install
npm run db:migrate && npm run db:seed
npm start                               # http://localhost:3001/api/docs
```

`pg_cron` is optional. Migration 001 skips it with a notice if it isn't installed, and the schedules in migration 010 are commented out.

## Verified

On a throwaway PostgreSQL 17.9 (PostGIS, pgvector), from an empty database:

- `npm run db:migrate` applies all **12 migrations**; `npm run db:seed` applies the seed.
- Seed loads 2 vendors, 9 locations, 11 users and 18 products.
- `/api/health` reports a live database connection.

Not verified: the four third-party integrations. They need live credentials and were not exercised against the real services.

## Security notes

This repo was extracted from a working system. Cleaning it up for publication turned up four problems, all fixed here and each checked by running the server:

| Problem | Fix | Check |
|---------|-----|-------|
| Hardcoded fallback `JWT_SECRET`, so anyone could mint tokens | No default. Production refuses to start without one; development gets a random per-process secret | `NODE_ENV=production` with no secret exits with an error |
| `devAuth` made any unauthenticated request a super admin when `NODE_ENV=development` | Also requires `ALLOW_DEV_AUTH=true` | Without the flag: 401. With it: 200 |
| `express.static` served the **project root**, exposing `/.env` and source | Serves `public/` only | `/.env` and `/package.json` return 404 |
| Migration 004 (orders) referenced `products` before migration 007 created it, so a clean `db:migrate` failed | Products and inventory moved ahead of orders | Fresh database migrates end to end |

The seed also used product IDs beginning `g1000000-…`; `g` is not a hex digit, so a UUID column would reject them. They now start `91000000-…`.

## Not included

The browser front-end that the original system shipped with. It had operational data baked into its source, so it stays private.

## License

MIT
