# DayFlow AI — project status

_Last updated 2026-12-10. Everything marked "verified" was actually run; commands are in the README._

## Summary

| Level | State |
|---|---|
| Development | All planned modules implemented (exceptions listed below) |
| Locally runnable | **Yes** — `.\start-dayflow.ps1` (verified; the server listens on this computer only) |
| Functionally tested | **Yes** locally: 76 unit/integration + 18 browser tests, all passing |
| Live integrations verified | **No** — OpenAI, Supabase and Google OAuth were not exercised against the real services (no credentials) |
| Production readiness | **Assessed, not proven** — see risks |
| Publicly deployed | **No** |

## Modules

| Module | Status | Evidence / notes |
|---|---|---|
| Design system, shell, light/dark, responsive | Completed | Browser test: no horizontal scroll on 375, 768 and 1366 px for every page; screenshots reviewed |
| Landing page | Completed | No fabricated testimonials, stats or pricing (no billing exists) |
| Auth: register, login, logout, verify, forgot/reset, protected routes, sessions | Completed (local provider) | Browser tests incl. verification and reset links. Supabase provider coded, **untested live** |
| Google OAuth | Blocked by external dependency | Needs a Supabase project + Google client. Button appears only when configured |
| Onboarding + preferences | Completed | Saved to DB, used by scheduler; editable in Settings |
| Dashboard | Completed | Briefing is rule-based from real data (not AI-generated) and labelled so |
| Tasks (CRUD, archive, duplicate, subtasks, recurrence, dependencies, history, views, search/filter/sort, pagination) | Completed | Integration + browser tests. Recurrence edits the whole series (no "this occurrence only") |
| Scheduling engine | Completed | 12 unit tests (overlaps, breaks, dependencies, time zones, determinism, reschedule) + persistence/undo tests |
| Planner UI (day/week, drag, resize, edit dialog, undo, regenerate, unscheduled list, reschedule with approval) | Completed | Drag verified with a real mouse in Edge. Touch dragging is implemented with pointer events but **not tested on a touch device** |
| Calendar (day/week/month/agenda, recurring events, reminders, conflicts, drag) | Completed | Browser test. Google Calendar sync: **Not implemented** |
| Focus timer + tracking | Completed | Server-timestamped; idempotent; refresh, pause, expiry-while-away and duplicate requests tested. Multi-tab relies on 15 s polling |
| Website blocking extension | Completed | Tested in real Edge: connect, block, restart recovery, temp unblock, emergency exit, app→extension sync. Chrome not run (same engine) |
| AI assistant | Completed, **live API untested** | Tool loop, approval gate, validation and cross-user isolation tested against a local stand-in for the Responses API (contract test) |
| AI coach, schedule explanation | Completed, **live API untested** | Same. Measured facts are shown without AI |
| Habits | Completed | Streak unit tests (time-zone based), browser test |
| Analytics | Completed | From DB only; no-data vs zero tested. Charts have table view |
| Notifications | Completed | In-app, read/unread, history, preferences, dedupe-key idempotency tested. Browser alerts only while a tab is open |
| Settings, export, account deletion | Completed | Browser test incl. password re-entry; Supabase mode deletes via SQL cascade (untested live) |
| Security | Completed locally | See below |
| Redis / BullMQ | Not implemented (deliberately) | Not needed; see docs/DEPLOYMENT.md §3 |
| Windows scripts | Completed | start/stop re-verified 2026-12-10, incl. "already running", busy port and stop-when-not-running |
| Deployment docs | Completed | Nothing deployed |

## Tests actually executed (2026-12-10)

| Check | Result |
|---|---|
| `npm run typecheck` (app + extension) | passes, 0 errors |
| `npm run lint` | 0 errors, 0 warnings |
| `npm run build` | passes (19 routes + extension) |
| Unit tests (`node --test`) | 31 passed |
| Integration tests (embedded Postgres) | 45 passed (services, cross-screen consistency, RLS, AI contract, `postgres.js` driver over a socket) |
| Browser tests (Playwright, Edge) | 18 passed: landing, registration/verification, onboarding, dashboard, task create/edit/complete, timetable generate/accept/drag/edit/undo, calendar, focus timer + refresh, habits, analytics, notifications, search, settings, export, password change, logout, recovery, deletion, protected routes, API authorization/CSRF/rate limit, extension, responsive layouts, button wrapping and dialog/drawer behaviour at 320–1366 px, AI approval card (local stand-in for OpenAI) |
| Skipped | 0 |

## Decisions that differ from the brief

* **Local mode + Supabase mode.** No Docker was available, so a local Supabase stack could not run. The same SQL migrations
  (with RLS) run on an embedded Postgres (PGlite) locally and on Supabase with `DATABASE_URL`. Authentication is a local
  provider (scrypt, cookie sessions) when Supabase isn't configured, and Supabase Auth when it is.
* **npm, not pnpm** — `pnpm.exe` is blocked by Windows Application Control on this machine.
* **WebAssembly Next.js compiler** (`--webpack`) — the native compiler is also blocked. `scripts/setup-swc.mjs` places the
  official WASM package where Next looks for it. Nothing in the security configuration was changed.
* **node:test instead of Vitest/Jest**, no React Testing Library — Vitest 4's bundler binary is blocked. UI behaviour is
  covered by Playwright instead.
* **No shadcn/ui, React Hook Form, calendar or DnD library** — small purpose-built components (native `<dialog>`,
  forms with server-side Zod validation, pointer-event drag) keep dependencies minimal.
* **Avatars** are stored as ≤200 KB data URLs in the profile row instead of Supabase Storage.
* **Interface language is English only.** The language preference is passed to the AI.
* **REST API** is one catch-all route with a central router (auth, CSRF, validation, errors) rather than ~60 route files.

## Security implemented

RLS on all 20 user tables with `owner_only` policies (tested to be enabled on every public table); composite foreign keys so
rows cannot reference another user's records; server-only tables (rate limits, local auth) unreachable by users; every
request runs as the `authenticated` role with the user's id; Zod validation on all inputs; parameterised SQL only;
same-origin (Origin / Sec-Fetch-Site) check on cookie-authenticated writes; httpOnly SameSite=Lax cookies; scrypt password
hashing; DB-backed rate limits on login, registration, reset, writes, extension API and AI; hashed extension tokens;
CSP, frame, nosniff, referrer and permissions headers; open-redirect-safe auth callback; no service-role key; AI tools run
under RLS, cannot write without approval, and treat task text as data; logs omit bodies and tokens; AI daily budget.

## Known limitations and risks

* Supabase auth/database path, OpenAI calls, Google OAuth are **unverified against live services**.
* AI approval safeguards are tested against a stand-in only; remaining limits are in docs/OPENAI_INTEGRATION.md §A.
* Dashboard progress counts only today's list (finished today, due today, overdue); open tasks without a due date are excluded.
* A focus session completed with no active time is stored as cancelled; the screen does not yet explain this when it happens.
* Local mode: one server process per data folder; email verification/reset "emails" are files in `.dayflow\outbox`.
* CSP allows inline scripts (required by Next.js without nonce infrastructure).
* No automated accessibility audit (axe) was run; keyboard operation, labels, native dialogs and contrast tokens were
  designed for it but are not certified. Touch devices and real phones were not used (viewport emulation only).
* Recurring events/tasks apply changes to the whole series.
* The in-app rate limiter keys on `X-Forwarded-For`, which is only trustworthy behind a proxy such as Vercel.
* Free Supabase tier has limited email sending and no point-in-time backups.

## Remaining tasks (need you)

1. Follow docs/OPENAI_INTEGRATION.md. Variables are listed in docs/ENVIRONMENT.md.
2. To go live: create a Supabase project, run `npm run db:migrate`, set the variables in docs/DEPLOYMENT.md, and test sign-up.
3. Optional: Google OAuth client, hosting account, extension store accounts.
