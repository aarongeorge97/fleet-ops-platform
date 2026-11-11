# fleet-ops-platform

[![ci](https://github.com/aarongeorge97/fleet-ops-platform/actions/workflows/ci.yml/badge.svg)](https://github.com/aarongeorge97/fleet-ops-platform/actions/workflows/ci.yml)

A **prototype** API and Postgres schema for a multi-tenant delivery network: vendors with many store locations, fleets with vehicles and drivers, customers, orders, routing, a financial ledger, vehicle telemetry, real-time events, and a schema for AI agents that work the same data.

Node 20+ (Express, `pg`, `ws`) on PostgreSQL with PostGIS and pgvector. **All seed data is synthetic.** Every company, person, address, email and phone number in `database/seeds/` is fictional.

## Security status: a prototype, not yet safe for more than one tenant

Authentication works (and is tested). **Authorization and tenant isolation do not.** An independent audit of this exact code, with permalinks to every finding, is in [principal-audit's example report](https://github.com/aarongeorge97/claude-skill-principal-audit/blob/main/examples/audit-fleet-ops-platform.md). The short version:

- Of the 41 data handlers, **one** has a role check, and none scopes by the caller's tenant, so any logged-in user can read and write every tenant's data.
- The row-level-security policies in migration 009 exist, but the API **never sets the context they read** (`queryWithRLS` has no callers) and the policies use `ENABLE`, not `FORCE`. Treat them as a design sketch, not a defence.
- The WebSocket stream has no authentication, and five integration endpoints are open to every logged-in user.

I wrote an earlier version of this README that said roles were "enforced in the database with RLS". That was wrong and I found it while auditing my own repo. The fix plan (M0 to M3, with quick wins flagged) is in the report. Until M1 lands, run this with a single tenant only.

## What is in it

| Area | Where | Notes |
|------|-------|-------|
| Schema | `database/migrations/001–012` | Identity hierarchy, customers, products and inventory, orders, routing, ledger, telemetry, row-level security, materialized views, event stream, AI-agent tables |
| Roles | `009_rls_policies.sql`, `server/middleware/auth.js` | `SUPER_ADMIN`, `VENDOR_ADMIN`, `FLEET_OWNER`, `DISPATCHER`, `DRIVER` are defined in the schema and carried in the token. **Enforcement is not wired up yet**: see Security status below |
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

## Tests

```bash
npm test        # 16 tests, no database needed
```

The tests pin each security fix and each bug found while preparing this repo: `test/security.test.js` loads the auth module in a fresh process with different environments, drives the middleware directly, and starts the real server on a free port to confirm that source files and dotfiles return 404 and that API routes demand a token. `test/schema.test.js` checks the SQL statically: every foreign key must point at a table created earlier (and a test proves the check really detects the old ordering bug), every seed UUID must be valid hex, and the seed may contain only reserved-range fictional emails and phone numbers.

I checked them by re-introducing the original bugs in a copy, one at a time: the hardcoded JWT fallback, `devAuth` ignoring its opt-in, `devAuth` working in production, serving the project root, `requireRole` letting everyone through, accepting invalid tokens, a non-hex seed UUID, and the old migration order. All eight fail the suite. (My first attempt at the UUID mutation silently changed nothing, so it looked like a survivor. I redid it with a method that confirms the change landed.)

CI runs these tests. It does **not** run the migrations, which need PostGIS and pgvector; those were verified by hand as described below.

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
