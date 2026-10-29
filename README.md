# subtracker-api

Backend for the subscription reminder app (working name; rename later). Express 5 + TypeScript, Postgres via Drizzle, deployed on Brimble.

**Milestone 1 (this commit): foundation.** Project setup, environment validation, database schema and migrations, health checks, JSON error handling, tests against a real Postgres.

## Requirements

- Node 22+
- Postgres 16 (Brimble managed Postgres in production; any local Postgres for development)

## Local setup

```bash
npm install
cp .env.example .env          # then set DATABASE_URL to your local database
npm run db:migrate            # create the tables
npm run dev                   # http://localhost:3000/health
```

## Scripts

| Script | What it does |
|---|---|
| `npm run dev` | Start with auto-reload, reading `.env` |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the compiled server |
| `npm run typecheck` | Type-check without building |
| `npm run db:generate` | Create a new migration after editing `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations locally (reads `.env`) |
| `npm run db:migrate:prod` | Apply migrations from `dist/` using platform env vars |
| `npm run db:studio` | Browse the database in Drizzle Studio |
| `npm test` | Run the tests (needs `TEST_DATABASE_URL`) |

## Tests

Tests run against a real Postgres. **Use a throwaway database: the suite drops everything in it first.**

```bash
createdb subtracker_test
TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/subtracker_test npm test
```

## Changing the schema

1. Edit `src/db/schema.ts`.
2. `npm run db:generate -- --name short_description` writes a new SQL file to `drizzle/`.
3. Read the generated SQL, then `npm run db:migrate`.
4. Commit the schema change and the migration together. Never edit a migration that has already run in production; add a new one.

## Project structure

```
src/
  server.ts              entry point: env, database pool, HTTP server, graceful shutdown
  app.ts                 Express app factory (used by the server and the tests)
  env.ts                 environment variables, validated with zod
  db/
    schema.ts            all tables
    index.ts             database connection
    migrate.ts           migration runner
  routes/health.ts       /health and /health/ready
  middleware/            error and 404 handling
  lib/http-error.ts      typed HTTP errors
drizzle/                 generated SQL migrations (committed)
test/                    tests against a real Postgres
```

## Data model

| Table | Holds |
|---|---|
| `user`, `session`, `account`, `verification` | Better Auth's tables (wired up in milestone 2), plus `timezone`, `plan` and `role` on the user |
| `subscriptions` | Name, category, amount in minor units + ISO currency, interval, anchor day (month-end snapping), next payment date, trial flag, status |
| `payments` | One row per subscription per due date: expected / confirmed / skipped / cancelled, and where the confirmation came from |
| `reminder_digests` | Each message sent to a user (email, push, WhatsApp) and its delivery status |
| `reminder_log` | One row per subscription + due date + offset. The unique index makes double-sends impossible |
| `admin_audit_log` | What admins did in the internal dashboard |

Money is always an integer in minor units (`1549` + `USD` = $15.49). Due dates are plain calendar dates in the user's timezone.

## Deploying on Brimble

1. Create a Postgres database in Brimble and copy its private connection string.
2. Create a service from this repo with:
   - Build command: `npm ci && npm run build`
   - Start command: `npm run db:migrate:prod && npm start`
   - Health check path: `/health`
3. Environment variables: `NODE_ENV=production`, `DATABASE_URL`, `CORS_ORIGINS` (the admin dashboard's URL). Brimble provides `PORT`.

Running migrations in the start command is fine while there is one instance. Before turning on autoscaling, move migrations to a separate release step so two instances never run them at once.

## Next milestones

2. Auth: Better Auth with email + password, email verification and password reset through Resend, Google and Apple sign-in, token sessions for the mobile app, cookie sessions + admin role for the dashboard, rate limiting.
3. Subscriptions API: CRUD, Standard plan cap, billing-cycle maths.
4. Reminder engine: hourly job behind a protected endpoint for Brimble cron, timezone-aware digests, Resend template.
5. Deploy and end-to-end check.
