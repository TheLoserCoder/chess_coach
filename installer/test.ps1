# Installs the trainer as a player would, starts it, updates it over itself and removes it: `installer/test.ps1 <setup.exe>`.
# For a clean machine such as the one of GitHub, not for a computer where somebody plays.
param([Parameter(Mandatory)][string]$Setup, [string]$Shot = 'window.png')
$ErrorActionPreference = 'Stop'
$app = "$env:LOCALAPPDATA\Programs\ChessCoach"
$site = 'http://localhost:4273'
if (Test-Path $app) { throw "$app is there already" }
# As on a computer without Node.js.
$env:PATH = "$env:SystemRoot\System32;$env:SystemRoot;$env:SystemRoot\System32\WindowsPowerShell\v1.0"

function Check($what, $good) { if (-not $good) { throw "FAILED: $what" }; Write-Host "ok: $what" }
function Run($file, $arguments) {
  $process = Start-Process $file $arguments -PassThru
  if (-not $process.WaitForExit(600000)) { throw "$file did not end" }
  Check "$(Split-Path $file -Leaf) ended with $($process.ExitCode), 0 is expected" ($process.ExitCode -eq 0)
}
function Install { Run (Resolve-Path $Setup).Path '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' }
function Start-Trainer {
  $process = Start-Process wscript.exe "`"$app\start.vbs`"" -PassThru
  if (-not $process.WaitForExit(180000)) { throw 'start.vbs did not end' }
  if ($process.ExitCode -ne 0) { Get-Content "$app\data\launch.log", "$app\data\server.log" -ErrorAction SilentlyContinue; throw 'start.vbs failed' }
}
function Own { @(Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith("$app\") }) }

if (Get-Command node -ErrorAction SilentlyContinue) { throw 'Node.js is still in PATH' }
Install
Check 'no player data comes with the installer' (-not (Test-Path "$app\data\coach.db"))
Check 'shortcut in the menu' (Test-Path "$([Environment]::GetFolderPath('Programs'))\*.lnk")
Check 'shortcut on the desktop' (Test-Path "$([Environment]::GetFolderPath('Desktop'))\*.lnk")

Start-Trainer
$build = (Invoke-RestMethod "$site/api/app").build
Check "the trainer answers, build $build" ($build -eq (Get-Content "$app\dist\.build" -Raw))
Check 'the page opens' ((Invoke-WebRequest $site -UseBasicParsing).Content -match '<div id="root"')
Check 'lessons are there' (@((Invoke-RestMethod "$site/api/courses")).Count -gt 0)
$body = @{ fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'; depth = 10 } | ConvertTo-Json
$answer = Invoke-RestMethod "$site/api/engine" -Method Post -ContentType 'application/json' -Body $body
Check "Stockfish counts: $($answer | ConvertTo-Json -Depth 6 -Compress)" ($null -ne $answer)
Check 'Maia is loaded' ((Get-Item "$app\data\maia3-5m.pt").Length -gt 20000000)
Check 'the guide names the right port' ((Invoke-WebRequest "$site/api/guide" -UseBasicParsing).Content -match 'localhost:4273')
for ($i = 0; $i -lt 60 -and -not (Own | Where-Object { $_.ProcessName -eq 'electron' -and $_.MainWindowHandle -ne 0 }); $i++) { Start-Sleep 1 }
Check 'the window is open' (Own | Where-Object { $_.ProcessName -eq 'electron' -and $_.MainWindowHandle -ne 0 })
Start-Sleep 10
try {
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $area = [Windows.Forms.Screen]::PrimaryScreen.Bounds
  $picture = New-Object Drawing.Bitmap $area.Width, $area.Height
  [Drawing.Graphics]::FromImage($picture).CopyFromScreen(0, 0, 0, 0, $picture.Size)
  $picture.Save((Join-Path (Get-Location) $Shot))
} catch { Write-Warning "No picture of the screen: $_" }

# An update while the trainer is open.
Set-Content "$app\data\mine.txt" 'mine'
$made = (Get-Item "$app\data\coach.db").CreationTimeUtc
Install
Check 'the old trainer was stopped' ((Own).Count -eq 0)
Check 'the data outlived the update' ((Test-Path "$app\data\mine.txt") -and (Get-Item "$app\data\coach.db").CreationTimeUtc -eq $made)
Start-Trainer
Check 'the trainer answers after the update' ((Invoke-RestMethod "$site/api/app").build -eq $build)

Run "$app\unins000.exe" '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
for ($i = 0; $i -lt 60 -and (Test-Path "$app\unins000.exe"); $i++) { Start-Sleep 1 }
Check 'nothing of it runs' ((Own).Count -eq 0)
Check 'the program is gone' (-not (Test-Path "$app\server") -and -not (Test-Path "$app\node") -and -not (Test-Path "$app\data\electron"))
Check 'the data stays' ((Test-Path "$app\data\coach.db") -and (Test-Path "$app\data\mine.txt"))
