# DayFlow AI — working agreement

## Project facts
- Next.js 16 (webpack), React 19, TypeScript, Tailwind v4. Windows machine, Git Bash and PowerShell.
- GitHub: https://github.com/Manya1201s/DayFlow.git (`origin`, public). Production branch: `main`.
- Vercel project: `dayflow-ai` (team "manya's projects"), already linked to that repository.
  Live URL: https://dayflow-ai-self.vercel.app
- A push to `main` triggers a production deployment automatically. Do not create another repository or Vercel project, and do not run `vercel link`, `vercel deploy`, `vercel --prod` or `vercel env ...` unless the user asks.
- Local mode (embedded database in `.dayflow/`) is for the user's own computer only. Production uses Supabase; the Supabase and OpenAI settings live in Vercel, not in this repository.

## Checks (all must pass before any push)
Run from the project root:
1. `npm run typecheck`
2. `npm run lint`
3. `npm test` (unit and integration). Add or update tests for behaviour you change.
4. `npm run build`. The Next.js WASM SWC warnings on this machine are expected.
5. `npm run test:e2e` whenever UI, routes, auth, tasks, planner, focus or the assistant changed. It needs step 4 first and starts its own servers with a blank OpenAI key.

## Workflow for every feature request
1. Work in the local project only.
2. After implementing, run the checks above.
3. Review `git status` and `git diff`. Every changed file must belong to the request. Leave unrelated changes out, and tell the user about them.
4. Never commit or push: `.env.local` or any `.env.*` (except `.env.example`), API keys, tokens, passwords, credentials, `.dayflow/` data, local databases, backups, `test-results/`, or build output.
5. Stage files by name (never `git add -A` or `git add .`). Before committing, check `git diff --cached --name-only` for forbidden files and search the staged diff for secrets (for example `sk-`, `service_role`, `Bearer `, private-key headers, and the values of the keys in `.env.local`, without printing them).
6. If every check passes and nothing below applies, commit with a meaningful message and run `git push origin main`. The user has given standing permission for this, so do not ask each time.
7. Commit messages end with: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## STOP and ask before pushing when
- Any check fails, or a test was skipped, disabled or weakened to get a pass.
- A secret, credential or personal data is found in the diff, in history or in a file about to be committed.
- The change adds or edits a database migration (`supabase/migrations/`, `db/`), changes the schema, row-level security or data handling, or could lose or rewrite stored data.
- The change is destructive (deleting data or files, dropping tables, rewriting history, removing features).
- The change needs a new or changed environment variable in Vercel. Tell the user which one; never ask them to paste a secret into the chat.
- The push is rejected because the remote has new commits. Fetch, summarise the difference and ask. Do not merge or rebase on your own.

## Never
- Force-push (`--force` or `--force-with-lease`), or overwrite, amend or rewrite commits that are already on the remote.
- Delete remote branches or tags.
- Print, log, copy or upload secrets, including in reports and commit messages.
- Make OpenAI requests or spend credits to test or verify anything, locally or on the live site. Do not use the Assistant or Coach features to verify a deployment, and do not start the user's real server (`start-dayflow.ps1`) with the real key to test. Tests use a blank or dummy key with a local fake.
- Change application behaviour as a side effect of infrastructure or documentation work.

## After pushing
1. Confirm the commit is on GitHub: `git ls-remote origin refs/heads/main` should show the new SHA, and `git status -sb` should show no difference with `origin/main`.
2. Check the deployment (the Vercel CLI is logged in; `gh` is not installed):
   - `vercel ls dayflow-ai` lists recent deployments and their state.
   - `vercel inspect <deployment-url>` shows one deployment's state.
   - GitHub also shows a "Vercel" status for the commit: `https://api.github.com/repos/Manya1201s/DayFlow/commits/<sha>/status`.
   Wait for the deployment of the pushed commit. It normally takes one to two minutes; poll sparingly.
3. Verify the live site only with free requests: `GET https://dayflow-ai-self.vercel.app/api/health` should return `{"status":"ok"}`, and the home page should load.
4. Never say a deployment succeeded until Vercel reports it as **READY** for the pushed commit. If it is Building or Queued, say so. If it is Error or Canceled, report that, read the build log with `vercel inspect <url> --logs`, and stop and ask before pushing a fix.

## Final report after each push
- Commit SHA (short and full) and message.
- Files changed.
- Results of typecheck, lint, tests (with counts), build and, if run, browser tests. State exactly what was not run.
- Deployment state as reported by Vercel, and the live URL.
- Anything unverified or left for the user to decide.
