# Stops the installed trainer and its window before an update or removal. Only programs from this folder are touched,
# and not the uninstaller, which lies here too and waits for this script.
$root = $PSScriptRoot.TrimEnd('\') + '\'
$own = { Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.Path -and $_.Path.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -and $_.ProcessName -notlike 'unins*' } }
# The window first: it saves its place when it is closed politely.
& $own | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { [void]$_.CloseMainWindow() }
if (& $own) {
  try { Invoke-RestMethod -Method Post -TimeoutSec 5 'http://localhost:4273/api/app/stop' | Out-Null } catch { }
}
for ($i = 0; $i -lt 25 -and (& $own); $i++) { Start-Sleep -Milliseconds 200 }
& $own | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Milliseconds 500
