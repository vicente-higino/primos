# Updates a test copy named PrimosTeste from Gestao's API: good, tampered and broken releases. Needs an administrator window.
# Usage: powershell -ExecutionPolicy Bypass -File tests\updates.ps1 <folder> <package folder> <web port> <result file>
# node tests\updates-prepare.ts builds everything, serves it and prints this command. <folder>\<version> holds setups built with
# /DName=PrimosTeste and a test key: 0.3.0, a good 0.3.1 with a migration, and 0.3.2 with a migration and a server that cannot
# start. A web server must serve <folder>\www on the port.
param([Parameter(Mandatory)][string]$Folder, [Parameter(Mandatory)][string]$Package, [Parameter(Mandatory)][int]$Port, [Parameter(Mandatory)][string]$Result)
$ErrorActionPreference = 'Stop'
$name = 'PrimosTeste'
$programs = Join-Path $env:ProgramFiles $name
$data = Join-Path $env:ProgramData $name
$www = Join-Path $Folder 'www'
$clean = $false
Set-Content $Result "start $(Get-Date -Format s)" -Encoding UTF8
function Note($text) { Add-Content $Result $text -Encoding UTF8; Write-Host $text }
function Check($label, $ok) { if ($ok) { Note "ok   $label" } else { Note "FAIL $label"; throw $label } }
function Setup($file) { (Start-Process $file '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait -PassThru).ExitCode }
function Url($path) { "http://127.0.0.1:$((Get-Content "$data\config.json" -Raw | ConvertFrom-Json).apiPort)$path" }
function Health { try { Invoke-RestMethod (Url '/api/health') -TimeoutSec 3 } catch { $null } }
function Until($seconds, $test) { $end = (Get-Date).AddSeconds($seconds); while (-not (& $test) -and (Get-Date) -lt $end) { Start-Sleep 1 }; [bool](& $test) }
function Publish($version) { Remove-Item "$www\*" -Force; Copy-Item "$Folder\$version\*" $www }
function Api($path, $method = 'Get', $body = $null) { Invoke-RestMethod (Url $path) -Method $method -Headers $script:headers -Body $body -TimeoutSec 30 }
function Last { $file = "$programs\update-result.json"; if (Test-Path $file) { Get-Content $file -Raw -Encoding UTF8 | ConvertFrom-Json } }
# The last update is over: its result told, its helper ended and its download removed.
function Settled { try { (Api '/api/data/update').phase -eq 'idle' -and (Get-Service "${name}Updater").Status -eq 'Stopped' } catch { $false } }
function Begin($version, $again = $false) {
  Check 'ready for another update' (Until 90 { Settled })
  $view = Api '/api/data/update/check' Post
  Check "offers $version" ($view.ready -and $view.available.version -eq $version)
  $null = Api '/api/data/update' Post (@{ version = $version; again = $again } | ConvertTo-Json)
}
try {
  if ((Get-Service $name -ErrorAction SilentlyContinue) -or (Test-Path $programs) -or (Test-Path $data)) { throw "$name already exists on this PC" }
  $clean = $true
  New-Item -ItemType Directory -Force $www | Out-Null

  # A data folder first made by a person running Primos.cmd.
  $start = New-Object Diagnostics.ProcessStartInfo "$Package\PrimosService.exe", "console $name `"$data`""
  $start.UseShellExecute = $false; $start.RedirectStandardInput = $true; $start.CreateNoWindow = $true
  $manual = [Diagnostics.Process]::Start($start)
  Check 'runs by hand first' (Until 90 { Health })
  $login = @{ login = 'teste'; secret = [guid]::NewGuid().ToString() } | ConvertTo-Json
  $null = Invoke-RestMethod (Url '/api/setup') -Method Post -Body $login
  $manual.StandardInput.Close(); $null = $manual.WaitForExit(60000)
  Check 'install takes that folder over' ((Setup "$Folder\0.3.0\$name-Setup-0.3.0.exe") -eq 0 -and (Health).version -eq '0.3.0')
  Check 'keeps its account' (-not (Invoke-RestMethod (Url '/api/setup')).needed)
  $access = (Get-Acl $data).Access.IdentityReference.Value
  Check "only the system, administrators and the service have access ($($access -join ', '))" (@($access).Count -eq 3)

  New-ItemProperty "HKLM:\SYSTEM\CurrentControlSet\Services\$name" -Name Environment -PropertyType MultiString -Value "PRIMOS_UPDATE_URL=http://127.0.0.1:$Port/" | Out-Null
  Restart-Service $name; $null = Until 60 { Health }
  $session = Invoke-RestMethod (Url '/api/session') -Method Post -Body $login
  $script:headers = @{ authorization = "Bearer $($session.deviceToken)"; 'x-staff-session' = $session.token }

  # Without the changed files, the whole setup is downloaded.
  Publish '0.3.1'
  Remove-Item "$www\*-Files-*"
  $setup = Get-Item "$www\*.exe"
  $stream = [IO.File]::OpenWrite($setup.FullName); $stream.Position = 1000000; $stream.WriteByte(1); $stream.WriteByte(2); $stream.Close()
  Begin '0.3.1'
  Check 'refuses a damaged download' ((Until 120 { (Api '/api/data/update').phase -eq 'idle' }) -and (Api '/api/data/update').last.cause -eq 'damaged' -and (Health).version -eq '0.3.0')

  # Shortcuts as versions up to 0.9.1 made them.
  $shortcuts = "$env:PUBLIC\Desktop\$name.lnk", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\$name.lnk"
  function Target($file) { (New-Object -ComObject WScript.Shell).CreateShortcut($file).TargetPath }
  foreach ($file in $shortcuts) { $link = (New-Object -ComObject WScript.Shell).CreateShortcut($file); $link.TargetPath = "$programs\Primos.url"; $link.Save() }
  Remove-Item "$programs\Primos.exe"

  # Without the setup, only an update of the changed files can work.
  Publish '0.3.1'
  Remove-Item "$www\*.exe"
  Begin '0.3.1'
  Check 'updates to 0.3.1 with only the changed files' (Until 240 { (Health).version -eq '0.3.1' })
  Check 'reports success' ((Until 60 { (Last).to -eq '0.3.1' }) -and -not (Last).problem -and (Last).outcome -eq 'updated')
  # Turned off while a version is tried, so Windows cannot open it in the middle of a return.
  function Restarts { @(sc.exe qfailure $name | Select-String 'RESTART').Count }
  Check 'Windows restarts it after a failure again' ((Restarts) -eq 3)
  Check 'the update changes older shortcuts' ((Until 30 { (Target $shortcuts[1]) -eq "$programs\Primos.exe" }) -and (Target $shortcuts[0]) -eq "$programs\Primos.exe" -and (Test-Path "$programs\Primos.exe"))
  Check 'the session still works' ((Api '/api/data/update').version -eq '0.3.1')
  Check 'keeps the previous version for returning' (Test-Path "$programs\versions\0.3.0\PrimosService.exe")

  Check 'removes what it downloaded' ((Until 90 { Settled }) -and -not (Test-Path "$data\updates"))

  # What the limited account could do by itself: place its own files and call the helper.
  $null = New-Item -ItemType Directory -Force "$data\updates"
  Copy-Item "$Folder\0.3.2\*" "$data\updates"
  (Get-Content "$data\updates\latest.json" -Raw).Replace('0.3.2', '0.3.9') | Set-Content "$data\updates\latest.json" -NoNewline
  Rename-Item "$data\updates\$name-Setup-0.3.2.exe" "$name-Setup-0.3.9.exe"
  $at = (Last).at
  # Not Start-Service, which fails when the helper refuses and ends before it looks.
  $null = sc.exe start "${name}Updater"
  Check 'helper refuses a changed release' ((Until 90 { (Last).at -ne $at }) -and (Last).problem -match 'Assinatura' -and (Health).version -eq '0.3.1')
  Remove-Item "$data\updates" -Recurse -Force

  $at = (Last).at
  Publish '0.3.2'
  Begin '0.3.2'
  Check 'a broken version is tried and reported' ((Until 400 { (Last).at -ne $at }) -and (Last).to -eq '0.3.2' -and (Last).problem)
  Note "     $((Last).problem)"
  # 0.3.1 refuses a base that 0.3.2 migrated, so answering proves the data came back too.
  Check 'the result says that it returned and why' ((Last).outcome -eq 'returned' -and (Last).cause -eq 'start' -and -not (Last).kept)
  Check 'Windows restarts the previous version after a failure' ((Restarts) -eq 3)
  Check 'returns to 0.3.1 with its data' ((Until 60 { (Health).version -eq '0.3.1' }) -and -not (Invoke-RestMethod (Url '/api/setup')).needed)
  Check 'the session still works after returning' ((Api '/api/data/update').version -eq '0.3.1')
  Check 'Windows lists 0.3.1' ((Get-ItemProperty "HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$name-restaurante_is1").DisplayVersion -eq '0.3.1')
  Check 'no data copy is left beside the programs' (-not (Test-Path "$programs\before-update") -and -not (Test-Path "$programs\update"))
  Check 'can restart afterwards' ($(Restart-Service $name; Until 60 { (Health).version -eq '0.3.1' }))

  # A version that returned is not installed again without a person saying so.
  $null = Api '/api/data/update/check' 'Post'
  $refused = try { $null = Api '/api/data/update' 'Post' '{"version":"0.3.2"}'; $false } catch { $true }
  Check 'asks before trying it again' $refused

  # Another program takes the update's turn, as a setup opened by hand would. The helper waits for it.
  $at = (Last).at
  $turn = [IO.File]::Open("$programs\update.lock", 'OpenOrCreate', 'ReadWrite', 'None')
  Begin '0.3.2' $true
  Start-Sleep 20
  Check 'waits for its turn with Primos open' ((Health).version -eq '0.3.1' -and (Last).at -eq $at)
  $turn.Close()
  Check 'and then goes on' ((Until 400 { (Last).at -ne $at }) -and (Last).outcome -eq 'returned')
  $null = Until 60 { (Health).version -eq '0.3.1' }
  $null = Until 60 { (Get-Service "${name}Updater").Status -eq 'Stopped' }

  # As a power cut in the middle: everything of this copy ends at once, then Windows starts the service again.
  $steps = "$programs\update-steps.txt"
  $at = (Last).at
  Begin '0.3.2' $true
  Check 'reaches the new version' (Until 300 { (Test-Path $steps) -and (Get-Content $steps -ErrorAction SilentlyContinue) -contains 'trying' })
  Get-Process | Where-Object { $_.Path -like "$programs\*" -or $_.Name -like "$name-Setup-*" } | Stop-Process -Force -ErrorAction SilentlyContinue
  # Windows takes a moment to notice, and leaves a version on trial stopped until the computer starts again.
  $null = Until 30 { (Get-Service $name).Status -eq 'Stopped' }
  if ((Get-Service $name).Status -eq 'Stopped') { Start-Service $name -ErrorAction SilentlyContinue }
  Check 'an interrupted update is settled by itself' ((Until 400 { (Last).at -ne $at }) -and (Last).problem -match 'interrompida' -and (Last).cause -eq 'interrupted')
  Note "     $((Last).problem)"
  Check 'the previous version answers with its data' ((Until 60 { (Health).version -eq '0.3.1' }) -and -not (Invoke-RestMethod (Url '/api/setup')).needed)
  Check 'nothing of the interrupted update is left' (-not (Test-Path $steps) -and -not (Test-Path "$programs\before-update"))

  $null = Start-Process "$programs\unins000.exe" '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait
  $null = Until 60 { -not (Test-Path "$programs\unins000.exe") }
  Check 'uninstall removes both services' (-not (Get-Service "$name*" -ErrorAction SilentlyContinue))
  Note "     left in programs: $(@(Get-ChildItem $programs -Recurse -File -ErrorAction SilentlyContinue).Count) files"
  Check 'uninstall removes the programs' (-not (Test-Path $programs))
  Note 'PASS'
} catch {
  Note "ERROR $($_.Exception.Message) (line $($_.InvocationInfo.ScriptLineNumber))"
  Get-Content "$data\logs\primos.log" -Tail 25 -Encoding UTF8 -ErrorAction SilentlyContinue | ForEach-Object { Note "     $_" }
  Get-Content "$programs\update-result.json" -Encoding UTF8 -ErrorAction SilentlyContinue | ForEach-Object { Note "     $_" }
} finally {
  # Only what this run created, and only under the test name.
  if ($clean) {
    if ($manual -and -not $manual.HasExited) { $manual.StandardInput.Close(); $null = $manual.WaitForExit(60000) }
    if (Test-Path "$programs\unins000.exe") { $null = Start-Process "$programs\unins000.exe" '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait; Start-Sleep 5 }
    foreach ($service in "${name}Updater", $name) {
      if (Get-Service $service -ErrorAction SilentlyContinue) { Stop-Service $service -Force -ErrorAction SilentlyContinue; $null = sc.exe delete $service }
    }
    Remove-Item $data, $programs -Recurse -Force -ErrorAction SilentlyContinue
    Note "left behind: $(@($data, $programs | Where-Object { Test-Path $_ }) -join ', ')"
  }
  Note 'END'
}
