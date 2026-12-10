# DayFlow AI — Quick start (Windows)

1. Open the `dayflow-ai` folder, then open PowerShell in it
   (type `powershell` in the folder's address bar, or right-click → *Open in Terminal*).
2. Run:

   ```powershell
   .\start-dayflow.ps1
   ```

   If Windows says scripts are disabled, run this instead:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\start-dayflow.ps1
   ```

3. DayFlow opens at **http://localhost:3000**. Click *Sign up*, create an account and finish the short setup.

The first run installs packages and builds the app (a few minutes). Later runs start in seconds.
Your data is stored on this computer in the `.dayflow` folder.

To stop DayFlow:

```powershell
.\stop-dayflow.ps1
```

## Optional extras

| I want… | Do this |
|---|---|
| AI assistant and coach | Put your key in `.env.local` as `OPENAI_API_KEY=sk-...`, then stop and start DayFlow. |
| Website blocking | See [extension/README.md](extension/README.md) (Chrome or Edge, about two minutes). |
| Email links (verify / reset) | Local mode has no mail server. Links are saved as text files in `.dayflow\outbox`. Verification is off by default; set `LOCAL_REQUIRE_EMAIL_VERIFICATION=1` to try it. |
| A different port | `.\start-dayflow.ps1 -Port 3005` (a busy port is skipped automatically). |

## Troubleshooting

* **"Node.js is too old / not installed"** — install Node 22.18 or newer from nodejs.org.
* **Build or start fails** — the script prints the last log lines; the full log is `.dayflow\server.log`.
* **Windows "Application Control" warnings in the log** — harmless. Smart App Control blocks Next.js's native compiler, and DayFlow automatically uses the official WebAssembly one instead (a little slower to build).
* **Port in use** — the script picks the next free port and tells you. It never stops other programs.
