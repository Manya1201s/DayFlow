# Deploying DayFlow AI

> DayFlow has **not** been deployed anywhere. These steps create no resources by themselves; every service below is
> something you choose to sign up for. The Supabase path is implemented and its database layer is tested against a
> local Postgres, but it has **not been verified against a live Supabase project** (see PROJECT_STATUS.md).

## Architecture

One Next.js app (frontend + REST API at `/api/*`) and one Postgres database. No separate backend, Redis or workers are
required: reminders are idempotent database inserts triggered by polling or a cron call.

## 1. Supabase

1. Create a project (free tier works). Copy **Project URL**, **anon key** (Settings → API) and the **Session pooler**
   connection string (Connect → ORM/Direct → Session pooler; includes your database password).
2. Apply the schema from your machine:
   ```powershell
   $env:DATABASE_URL = "postgresql://postgres.<ref>:<password>@<host>:5432/postgres"
   npm run db:migrate
   ```
   (or run `supabase/migrations/*.sql` in order in the SQL editor / `supabase db push`).
3. Authentication → URL Configuration: set **Site URL** to your app URL and add `<APP_URL>/api/auth/callback`
   to **Redirect URLs**.
4. Email: Supabase's built-in mailer is rate limited; configure custom SMTP for real users.
5. Google sign-in (optional): enable the Google provider with your OAuth client, add Supabase's callback URL in the
   Google console, then set `GOOGLE_AUTH_ENABLED=1`.

## 2. Hosting (Vercel suggested)

Import the repository; framework preset Next.js. Set the build command to `next build --webpack` (the extension build
is not needed on the server) and set environment variables:

| Variable | Value |
|---|---|
| `APP_URL` | your public https URL (no trailing slash) |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | from Supabase |
| `DATABASE_URL` | the pooler connection string (server only) |
| `OPENAI_API_KEY`, `OPENAI_MODEL`, `AI_DAILY_LIMIT` | optional, for AI |
| `CRON_SECRET` | long random string, for reminders |
| `GOOGLE_AUTH_ENABLED` | `1` only if configured |

Never set `DAYFLOW_ALLOW_LOCAL_MODE` on a public deployment (the app refuses to start local mode on Vercel).
The service-role key is **not used anywhere** and must not be added.

## 3. Reminders when nobody has the app open

Open tabs poll `/api/notifications` every minute, which generates due reminders. For reminders without an open tab,
call `GET /api/cron/notifications` with header `Authorization: Bearer <CRON_SECRET>` every 5 minutes (Vercel Cron on a
paid plan, GitHub Actions schedule, or any external pinger). Duplicates are impossible (unique dedupe keys).

## 4. Health, logging, monitoring

* `GET /api/health` runs `select 1`; use it for uptime checks.
* Errors are logged to stdout without request bodies or tokens. To add Sentry/OpenTelemetry, hook
  `errorResponse()` in `src/lib/api/router.ts` (the single place unhandled API errors pass through).
* CORS: the API is same-origin only; the extension uses bearer tokens with host permission, so no CORS headers are needed.

## 5. Backups

Supabase free tier has no downloadable automatic backups; Pro includes daily backups and point-in-time recovery as an
add-on. Either way, run a periodic `pg_dump "$DATABASE_URL" --schema=public -Fc -f dayflow.dump` and store it
somewhere safe. Users can also export their own data from Settings.

## 6. Extension

Chrome Web Store / Edge Add-ons publishing needs developer accounts (Chrome has a one-time fee) and a privacy policy;
nothing is submitted by this repository. For a deployed app, users enter your https address in the extension options and
approve the permission prompt.

## Cost controls

AI calls are limited per user per day (`AI_DAILY_LIMIT`), requests are capped at a few thousand output tokens, tool
rounds at six, and no AI call happens for features that don't need it (scheduling, briefing, analytics are deterministic).
