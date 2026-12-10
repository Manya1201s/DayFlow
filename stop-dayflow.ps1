<#
.SYNOPSIS
  Stops the DayFlow server started by start-dayflow.ps1. Only that process is touched.
#>
Set-Location $PSScriptRoot
$pidFile = Join-Path $PSScriptRoot '.dayflow\server.pid'

if (-not (Test-Path $pidFile)) { Write-Host "DayFlow is not running (no saved process)."; exit 0 }
$saved = Get-Content $pidFile | ConvertFrom-Json
$process = Get-CimInstance Win32_Process -Filter "ProcessId=$($saved.pid)" -ErrorAction SilentlyContinue

# Make sure the id still belongs to our server before stopping anything.
if ($process -and $process.CommandLine -match 'next' -and $process.CommandLine -match 'start') {
  & taskkill /PID $saved.pid /T /F | Out-Null
  Write-Host "DayFlow stopped." -ForegroundColor Green
} else {
  Write-Host "The saved process is no longer a DayFlow server; nothing was stopped."
}
Remove-Item $pidFile -Force
