# Installs, breaks, upgrades and removes a test copy of Primos named PrimosTeste. Needs an administrator window.
# Usage: powershell -ExecutionPolicy Bypass -File tests\installer.ps1 <old setup.exe> <new setup.exe> <result file>
# Build both setups with /DName=PrimosTeste. The real service, programs and data (Primos) are never touched.
param([Parameter(Mandatory)][string]$Old, [Parameter(Mandatory)][string]$New, [Parameter(Mandatory)][string]$Result)
$ErrorActionPreference = 'Stop'
$name = 'PrimosTeste'
$programs = Join-Path $env:ProgramFiles $name
$data = Join-Path $env:ProgramData $name
$log = Join-Path $data 'logs\primos.log'
$clean = $false
Set-Content $Result "start $(Get-Date -Format s)" -Encoding UTF8
function Note($text) { Add-Content $Result $text -Encoding UTF8; Write-Host $text }
function Check($label, $ok) { if ($ok) { Note "ok   $label" } else { Note "FAIL $label"; throw $label } }
function Setup($file) { (Start-Process $file '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait -PassThru).ExitCode }
function Url($path) { "http://127.0.0.1:$((Get-Content "$data\config.json" -Raw | ConvertFrom-Json).apiPort)$path" }
function Health { try { Invoke-RestMethod (Url '/api/health') -TimeoutSec 3 } catch { $null } }
function Version($file) { ([regex]'-Setup-(.+)\.exe$').Match($file).Groups[1].Value }
function Children { Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -like "$programs\*" } }
try {
  if ((Get-Service $name -ErrorAction SilentlyContinue) -or (Test-Path $programs) -or (Test-Path $data)) { throw "$name already exists on this PC" }
  $clean = $true
  Check 'first install exits 0' ((Setup $Old) -eq 0)
  $service = Get-CimInstance Win32_Service -Filter "Name='$name'"
  Check 'service runs and starts with Windows' ($service.State -eq 'Running' -and $service.StartMode -eq 'Auto')
  Check 'service uses its own account' ($service.StartName -eq "NT SERVICE\$name")
  $owners = @(Children | ForEach-Object { (Invoke-CimMethod -InputObject $_ -MethodName GetOwner).User } | Sort-Object -Unique)
  Check "every process uses that account ($owners)" ($owners.Count -eq 1 -and $owners[0] -eq $name)
  $health = Health
  Check 'answers with the installed version, not a demo' ($health.version -eq (Version $Old) -and -not $health.demo)
  $access = (Get-Acl $data).Access
  Note ('     ' + (($access | ForEach-Object { $_.IdentityReference.Value }) -join ', '))
  Check 'other Windows users cannot read the data' (-not ($access | Where-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -in 'S-1-5-32-545', 'S-1-1-0', 'S-1-5-11' }))
  $rule = @(Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue)
  Check 'firewall opens HTTPS to the local network only' ($rule.Count -eq 1 -and ($rule | Get-NetFirewallAddressFilter).RemoteAddress -eq 'LocalSubnet' -and (($rule | Get-NetFirewallPortFilter).LocalPort -join ',') -eq '443,80')
  Check 'shortcut points to Primos' ((Get-Content "$programs\Primos.url" -Raw) -match [regex]::Escape((Url '/api/open')))

  $run = 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Run'
  function TrayPath($version) { "$programs\versions\$version\PrimosTray.exe" }
  function Tray { @(Get-Process PrimosTray -ErrorAction SilentlyContinue | Where-Object { $_.Path -like "$programs\*" }) }
  Check 'icon starts with Windows' ((Get-ItemProperty $run).$name -eq "`"$(TrayPath (Version $Old))`" $name")
  Check 'shortcut and program list have an icon' (Test-Path "$programs\primos.ico")
  $serviceHost = Join-Path $programs "versions\$(Version $Old)\PrimosService.exe"
  foreach ($verb in 'stop', 'start', 'restart') {
    $code = (Start-Process $serviceHost "$verb $name" -Wait -PassThru -WindowStyle Hidden).ExitCode
    $deadline = (Get-Date).AddSeconds(90)
    while ($verb -ne 'stop' -and -not (Health) -and (Get-Date) -lt $deadline) { Start-Sleep 1 }
    Check "icon's $verb works" ($code -eq 0 -and [bool](Health) -eq ($verb -ne 'stop'))
  }
  $null = Start-Process (TrayPath (Version $Old)) $name

  $login = @{ login = 'teste'; secret = [guid]::NewGuid().ToString() } | ConvertTo-Json
  $null = Invoke-RestMethod (Url '/api/setup') -Method Post -Body $login
  $session = Invoke-RestMethod (Url '/api/session') -Method Post -Body $login
  $headers = @{ authorization = "Bearer $($session.deviceToken)"; 'x-staff-session' = $session.token }
  $seen = @((Invoke-RestMethod (Url '/api/printers/windows') -Headers $headers).queues.name)
  $installed = @(Get-Printer | Where-Object Type -eq 'Local' | ForEach-Object Name)
  Check "service sees the $($installed.Count) local printer(s)" (-not ($installed | Where-Object { $_ -notin $seen }))

  $cards = @(Get-NetAdapter -Physical | Where-Object Status -eq 'Up' | ForEach-Object ifIndex)
  $expected = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -AddressFamily IPv4 | Where-Object { $cards -contains $_.ifIndex } | ForEach-Object { (Get-NetIPAddress -InterfaceIndex $_.ifIndex -AddressFamily IPv4).IPAddress })
  $lan = (Invoke-RestMethod (Url '/api/settings') -Headers $headers).network.lan
  Check "service finds the network card's address ($lan)" ($expected -contains $lan)

  $deadline = (Get-Date).AddSeconds(90)
  while (-not (Test-Path "$data\backups\*.dump") -and (Get-Date) -lt $deadline) { Start-Sleep 1 }
  Check 'service saves its daily copy' (Test-Path "$data\backups\*.dump")

  $launcher = Children | Where-Object { $_.CommandLine -like '*launcher.ts*' }
  Stop-Process -Id @($launcher)[0].ProcessId -Force
  $deadline = (Get-Date).AddSeconds(60); Start-Sleep 2
  while (-not (Health) -and (Get-Date) -lt $deadline) { Start-Sleep 1 }
  Check 'comes back by itself after a crash' ((Health).ok -and (Get-Service $name).Status -eq 'Running')

  Check 'upgrade exits 0' ((Setup $New) -eq 0)
  Check 'upgrade runs the new version' ((Health).version -eq (Version $New))
  Check 'upgrade moves the firewall rule' ((@(Get-NetFirewallRule -DisplayName $name) | Get-NetFirewallApplicationFilter).Program -like "*\versions\$(Version $New)\node\node.exe")
  $deadline = (Get-Date).AddSeconds(30)
  while ((Tray).Path -ne (TrayPath (Version $New)) -and (Get-Date) -lt $deadline) { Start-Sleep 1 }
  Check 'running icon moves to the new version' ((Tray).Count -eq 1 -and (Tray).Path -eq (TrayPath (Version $New)))
  foreach ($place in "$env:PUBLIC\Desktop", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs") {
    Check "shortcut in $place can start Primos" ((New-Object -ComObject WScript.Shell).CreateShortcut("$place\$name.lnk").TargetPath -eq "$programs\Primos.exe")
  }
  $null = Start-Process (Join-Path $programs "versions\$(Version $New)\PrimosService.exe") "stop $name" -Wait -WindowStyle Hidden
  Check 'Primos is stopped before its shortcut opens' ((Get-Service $name).Status -eq 'Stopped')
  $null = Start-Process "$programs\Primos.exe"
  $deadline = (Get-Date).AddSeconds(90)
  while (-not (Health) -and (Get-Date) -lt $deadline) { Start-Sleep 1 }
  Check 'shortcut starts a stopped Primos' ((Health).version -eq (Version $New))
  Check 'upgrade keeps the accounts' (-not (Invoke-RestMethod (Url '/api/setup')).needed)
  Check 'older installer is refused' ((Setup $Old) -ne 0 -and (Health).version -eq (Version $New))
  Check 'same version can be installed again' ((Setup $New) -eq 0 -and (Health).version -eq (Version $New))

  $port = ([uri](Url '/')).Port
  $null = Start-Process "$programs\unins000.exe" '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait
  $deadline = (Get-Date).AddSeconds(60)
  while ((Test-Path "$programs\unins000.exe") -and (Get-Date) -lt $deadline) { Start-Sleep 1 }
  Check 'uninstall removes the service' (-not (Get-Service $name -ErrorAction SilentlyContinue))
  Check 'uninstall removes the programs' (-not (Test-Path $programs))
  Check 'uninstall leaves nothing running' (-not (Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue))
  Check 'uninstall removes the icon' (-not (Tray) -and -not (Get-ItemProperty $run).$name)
  Check 'uninstall closes the firewall' (-not (Get-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue))
  Check 'uninstall keeps the data' ((Test-Path "$data\pg17\PG_VERSION") -and (Test-Path "$data\config.json"))
  Note 'PASS'
} catch {
  Note "ERROR $($_.Exception.Message)"
  if (Test-Path $log) { Get-Content $log -Tail 25 -Encoding UTF8 | ForEach-Object { Note "     $_" } }
} finally {
  # Only what this run created, and only under the test name.
  if ($clean) {
    if (Test-Path "$programs\unins000.exe") { $null = Start-Process "$programs\unins000.exe" '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART' -Wait; Start-Sleep 5 }
    if (Get-Service $name -ErrorAction SilentlyContinue) { Stop-Service $name -Force -ErrorAction SilentlyContinue; $null = sc.exe delete $name }
    Remove-NetFirewallRule -DisplayName $name -ErrorAction SilentlyContinue
    Remove-Item $data, $programs -Recurse -Force -ErrorAction SilentlyContinue
    Note "left behind: $(@($data, $programs | Where-Object { Test-Path $_ }) -join ', ')"
  }
  Note 'END'
}
