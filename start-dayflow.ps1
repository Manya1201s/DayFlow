<#
.SYNOPSIS
  Starts DayFlow AI locally and opens it in your browser.
.EXAMPLE
  .\start-dayflow.ps1
  .\start-dayflow.ps1 -Port 3005 -NoBrowser
#>
param(
  [int]$Port = 3000,
  [switch]$NoBrowser,
  [switch]$Rebuild
)

$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
$stateDir = Join-Path $PSScriptRoot '.dayflow'
$pidFile = Join-Path $stateDir 'server.pid'
$logFile = Join-Path $stateDir 'server.log'
New-Item -ItemType Directory -Force $stateDir | Out-Null

function Fail($message) { Write-Host "`nX $message" -ForegroundColor Red; exit 1 }
function Ok($message) { Write-Host "OK $message" -ForegroundColor Green }

Write-Host "DayFlow AI" -ForegroundColor Cyan

# 1. Node.js
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Fail "Node.js is not installed. Install version 22.18 or newer from https://nodejs.org and run this again." }
$version = [version](& node --version).TrimStart('v')
if ($version -lt [version]'22.18') { Fail "Node.js $version is too old. Install 22.18 or newer from https://nodejs.org." }
Ok "Node.js $version"

# 2. Package manager. npm is used because pnpm.exe can be blocked by Windows Application Control.
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) { Fail "npm was not found. Reinstall Node.js." }
Ok "npm $(& npm --version)"

# Already running? The embedded database allows only one server at a time.
if (Test-Path $pidFile) {
  $saved = Get-Content $pidFile | ConvertFrom-Json
  $existing = Get-CimInstance Win32_Process -Filter "ProcessId=$($saved.pid)" -ErrorAction SilentlyContinue
  if ($existing -and $existing.CommandLine -match 'next') {
    Ok "DayFlow is already running at http://localhost:$($saved.port)"
    if (-not $NoBrowser) { Start-Process "http://localhost:$($saved.port)" }
    exit 0
  }
  Remove-Item $pidFile -Force
}

# 3. Dependencies
if (-not (Test-Path 'node_modules\next')) {
  Write-Host "Installing dependencies (first run only)..."
  & npm install --no-fund --no-audit
  if ($LASTEXITCODE -ne 0) { Fail "npm install failed. Check your internet connection and the messages above." }
}
Ok "Dependencies installed"

# 4. Environment
if (-not (Test-Path '.env.local')) {
  Copy-Item '.env.example' '.env.local'
  Ok "Created .env.local from .env.example"
}
$env_ = @{}
Get-Content '.env.local' | ForEach-Object { if ($_ -match '^\s*([A-Z_]+)\s*=\s*(.*)\s*$') { $env_[$Matches[1]] = $Matches[2] } }
$supabase = $env_['NEXT_PUBLIC_SUPABASE_URL'] -and $env_['NEXT_PUBLIC_SUPABASE_ANON_KEY']
if ($supabase) {
  if (-not $env_['DATABASE_URL']) { Fail "Supabase is configured but DATABASE_URL is empty in .env.local." }
  Ok "Mode: Supabase"
} else {
  Ok "Mode: local (accounts and data stay on this computer, in .dayflow\)"
}
if ($env_['OPENAI_API_KEY']) { Ok "OpenAI key found (assistant and coach enabled)" }
else { Write-Host "-- No OPENAI_API_KEY in .env.local: the assistant and AI coach will show a setup message. Everything else works." -ForegroundColor Yellow }

# 5. Port: use the requested one if free, otherwise the next free one.
function PortBusy($p) { [bool](Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue) }
$chosen = $Port
while (PortBusy $chosen) { $chosen++ ; if ($chosen -gt $Port + 20) { Fail "No free port found between $Port and $($Port + 20)." } }
if ($chosen -ne $Port) { Write-Host "-- Port $Port is in use by another program (left untouched). Using $chosen instead." -ForegroundColor Yellow }
Ok "Port $chosen"

# 6. Build when missing or out of date
$buildId = Join-Path '.next' 'BUILD_ID'
$stale = $Rebuild -or -not (Test-Path $buildId)
if (-not $stale) {
  $built = (Get-Item $buildId).LastWriteTime
  $newest = Get-ChildItem src, extension\src, extension\static, supabase, db, package.json, next.config.mjs, .env.local -Recurse -File |
    Sort-Object LastWriteTime -Descending | Select-Object -First 1
  $stale = $newest.LastWriteTime -gt $built
}
if ($stale) {
  Write-Host "Building DayFlow (about a minute)..."
  $env:NEXT_TELEMETRY_DISABLED = '1'
  & npm run build
  if ($LASTEXITCODE -ne 0) { Fail "The build failed. See the messages above." }
}
Ok "Build ready"

# 7. Start the server in the background, reachable from this computer only
$env:APP_URL = "http://localhost:$chosen"
$env:NEXT_TELEMETRY_DISABLED = '1'
$process = Start-Process -FilePath $node.Source -ArgumentList @('node_modules\next\dist\bin\next', 'start', '-p', $chosen, '-H', '127.0.0.1') `
  -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru `
  -RedirectStandardOutput $logFile -RedirectStandardError "$logFile.err"
@{ pid = $process.Id; port = $chosen } | ConvertTo-Json | Set-Content $pidFile

# 8. Wait until it answers
$url = "http://localhost:$chosen"
$ready = $false
for ($i = 0; $i -lt 90 -and -not $ready; $i++) {
  if ($process.HasExited) { break }
  try { $ready = (Invoke-RestMethod "$url/api/health" -TimeoutSec 3).status -eq 'ok' } catch { Start-Sleep -Seconds 1 }
}
if (-not $ready) {
  Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
  if (-not $process.HasExited) { Stop-Process -Id $process.Id -Force }
  Write-Host "`nLast log lines:" -ForegroundColor Yellow
  Get-Content $logFile, "$logFile.err" -Tail 15 -ErrorAction SilentlyContinue
  Fail "DayFlow did not start. Details are in .dayflow\server.log"
}

Ok "DayFlow is running at $url"
Write-Host "Stop it with: .\stop-dayflow.ps1" -ForegroundColor Cyan
if (-not $NoBrowser) { Start-Process $url }
