# Environment variables

Put real values only in `.env.local` (ignored by Git) or in your host's secret settings. Never in `.env.example`.

A variable set in Windows itself (user or system environment) **overrides** `.env.local`. If a value seems ignored,
check there first.

## What each stage needs

| Stage | Required |
|---|---|
| Local use, no AI (today) | `DAYFLOW_ALLOW_LOCAL_MODE=1` |
| Local use with OpenAI (next) | the above, plus `OPENAI_API_KEY` |
| Supabase (later) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `DATABASE_URL` |
| Public deployment (later) | the Supabase three, `APP_URL`, `CRON_SECRET` (for background reminders), `OPENAI_API_KEY` (for AI) |

## Application variables (listed in `.env.example`)

| Name | Secret | Default | Purpose |
|---|---|---|---|
| `APP_URL` | no | `http://localhost:3000`; on Vercel, `https://` + the project's production domain | Public address used in email and sign-in links. An `https://` value (or running on Vercel) turns on secure cookies. Set it explicitly in production, especially with a custom domain. `start-dayflow.ps1` sets it to the port it picks. |
| `DAYFLOW_ALLOW_LOCAL_MODE` | no | off | `1` allows the built app to run without Supabase. Never set it on a public deployment. |
| `LOCAL_REQUIRE_EMAIL_VERIFICATION` | no | off | `1` requires verification; the "emails" are files in `.dayflow\outbox`. Local mode only. |
| `NEXT_PUBLIC_SUPABASE_URL` | no (sent to browsers) | empty | Supabase project URL. Setting both Supabase values switches to Supabase mode. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | no (sent to browsers) | empty | Supabase anon/publishable key. **Never** put the service-role key here or anywhere in this app. |
| `DATABASE_URL` | **yes** | empty | Postgres connection string including the password. Required in Supabase mode. |
| `GOOGLE_AUTH_ENABLED` | no | `0` | `1` shows "Continue with Google" (Supabase mode only). |
| `OPENAI_API_KEY` | **yes** | empty | Enables assistant, coach and schedule explanation. Server only. |
| `OPENAI_MODEL` | no | `gpt-5.4-mini` | Must support the Responses API, function calling, structured outputs and reasoning. |
| `AI_DAILY_LIMIT` | no | `50` | AI requests per user per 24 hours (not API calls: one chat request can make up to 6). |
| `CRON_SECRET` | **yes** | empty | Bearer token for `GET /api/cron/notifications`. Use a long random string. |

`NEXT_PUBLIC_*` values are baked in when the app is **built**; the others are read when the server **starts**.
After editing `.env.local`, run `.\stop-dayflow.ps1` and then `.\start-dayflow.ps1` (it rebuilds when needed).

## Other variables the code or tools read (not needed in `.env.local`)

| Name | Used by | Note |
|---|---|---|
| `DAYFLOW_DATA_DIR` | app | Local database folder. Default `.dayflow`. The browser tests use a throwaway one. |
| `OPENAI_BASE_URL`, `OPENAI_ORG_ID`, `OPENAI_PROJECT_ID` | OpenAI SDK | Leave unset. A stray `OPENAI_BASE_URL` would send requests, and your key, to another server. |
| `E2E_CHANNEL` | browser tests | Browser to use. Default `msedge`. |
| `NEXT_TELEMETRY_DISABLED` | start script | Set automatically. |
| `NODE_ENV`, `VERCEL` | Next.js / host | Set automatically. |
