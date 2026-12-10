# DayFlow AI

An AI-assisted personal productivity app: tasks, calendar, deterministic timetabling, focus sessions with website
blocking, habits, analytics, notifications, and an assistant/coach that works from your real data.

**Run it (Windows):** `.\start-dayflow.ps1` → http://localhost:3000. See [QUICK_START.md](QUICK_START.md).
**Status and honest test results:** [PROJECT_STATUS.md](PROJECT_STATUS.md). **Deploying:** [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

## How it works

* **Next.js 16 / React 19 / TypeScript / Tailwind 4.** One app: pages plus a REST API at `/api/*`
  (`src/lib/api` — central router; `src/lib/services` — business logic; `src/lib/domain` — pure logic).
* **Postgres with Row Level Security.** `supabase/migrations/*.sql` is the schema. Each request runs in a transaction as the
  `authenticated` role with the user's id, exactly like Supabase's own API, so isolation holds on both databases:
  * *Local mode* (no Supabase variables): embedded Postgres (PGlite) in `.dayflow/`, local accounts.
  * *Supabase mode*: Supabase Auth + `DATABASE_URL`.
* **Scheduling is deterministic** (`src/lib/domain/scheduler.ts`). AI never calculates times; it explains and proposes,
  and every AI-proposed change waits for approval (`src/lib/services/ai.ts`).
* **Browser extension** (`extension/`, Manifest V3) blocks sites with declarativeNetRequest during focus sessions.

## Commands

```powershell
npm run dev            # development server (http://localhost:3000)
npm run build          # production build + extension build (extension/dist)
npm run typecheck
npm run lint
npm test               # unit + integration (Node's built-in test runner)
npm run test:e2e       # Playwright in an installed Edge; run `npm run build` first
npm run db:migrate     # apply migrations to DATABASE_URL (Supabase)
```

Environment variables are documented in [.env.example](.env.example) (placeholders only; `.env.local` is git-ignored).

## Notes for this machine

Windows Smart App Control blocked `pnpm.exe`, Next's native compiler and Vitest's bundler, so the project uses npm,
Next's official WebAssembly compiler (`scripts/setup-swc.mjs`) and `node:test`. On a machine without those restrictions
the native compiler is used automatically.
