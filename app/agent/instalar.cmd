<# :
@echo off
title Primos - Impressora deste computador
set "PRIMOS_SETUP=%~f0"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -Command "& ([scriptblock]::Create([IO.File]::ReadAllText($env:PRIMOS_SETUP)))"
echo.
if not defined PRIMOS_AGENT_DIR pause
exit /b
#>
# Either a user shortcut or a Local Service task at boot. No inbound connections.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$server = '@@SERVER@@'
$startup = '@@STARTUP@@'
$agent = @'
@@AGENT@@
'@
$printer = @'
@@PRINTER@@
'@
try {
  Write-Host "Primos - conectando a $server"
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  # Set only by the automated test: installs elsewhere, without starting or changing Windows startup.
  $test = [bool]$env:PRIMOS_AGENT_DIR
  $boot = $startup -eq 'boot'
  $taskName = 'Primos-Impressao'
  $folder = if ($test) { $env:PRIMOS_AGENT_DIR } elseif ($boot) {
    $principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
    if (!$principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
      throw 'Clique com o botão direito no instalador e escolha Executar como administrador. Ou baixe a opção Ao entrar no Windows.'
    }
    Join-Path ([Environment]::GetFolderPath('ProgramFiles')) 'Primos-Impressao'
  } else { Join-Path $env:LOCALAPPDATA 'Primos-Impressao' }
  $null = New-Item -ItemType Directory -Force $folder
  $main = Join-Path $folder 'agente.ps1'
  $exe = Join-Path $PSHOME 'powershell.exe'
  $arguments = "-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -WindowStyle Hidden -File `"$main`""
  if ($boot) {
    Add-Type -AssemblyName System.Security
    if (!$test) {
      if ((Get-Item -LiteralPath $folder).Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Pasta de instalação inválida.' }
      # Local Service can read, never replace the scripts or configuration. Use SIDs on translated Windows.
      $acl = [Security.AccessControl.DirectorySecurity]::new()
      $acl.SetAccessRuleProtection($true, $false)
      foreach ($sid in 'S-1-5-32-544','S-1-5-18','S-1-5-19') {
        $rights = if ($sid -eq 'S-1-5-19') { 'ReadAndExecute' } else { 'FullControl' }
        $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new(
          [Security.Principal.SecurityIdentifier]::new($sid), $rights, 'ContainerInherit,ObjectInherit', 'None', 'Allow'))
      }
      Set-Acl -LiteralPath $folder -AclObject $acl
      $action = New-ScheduledTaskAction -Execute $exe -Argument $arguments -WorkingDirectory $folder
      $trigger = New-ScheduledTaskTrigger -AtStartup
      $account = New-ScheduledTaskPrincipal -UserId 'S-1-5-19' -LogonType ServiceAccount
      $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) `
        -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RestartCount 10 -RestartInterval (New-TimeSpan -Minutes 1)
      $existing = Get-ScheduledTask -TaskName $taskName -TaskPath '\' -ErrorAction SilentlyContinue
      if ($existing -and ($existing.Actions.Count -ne 1 -or $existing.Actions[0].Arguments -ne $arguments -or $existing.Actions[0].Execute -ne $exe)) {
        throw 'Já existe outra tarefa com o nome Primos-Impressao. Confira o Agendador de Tarefas.'
      }
    }
  }
  # Windows PowerShell needs the BOM to read accents.
  $utf8 = [Text.UTF8Encoding]::new($true)
  try {
    $access = Invoke-RestMethod -UseBasicParsing -Method Post -Uri "$server/api/print-agent/enroll" -TimeoutSec 15 `
      -ContentType 'application/json' -Body '{"code":"@@CODE@@"}'
  } catch {
    if ($_.Exception.Response) { throw 'Instalador vencido ou já usado. Baixe outro em Gestão > Impressoras.' }
    throw "Sem conexão com $server. Confira se o servidor está ligado e na mesma rede."
  }
  [IO.File]::WriteAllText($main, $agent, $utf8)
  [IO.File]::WriteAllText((Join-Path $folder 'imprimir.ps1'), $printer, $utf8)
  $token = if ($boot) {
    [Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Protect(
      [Text.Encoding]::UTF8.GetBytes($access.token), $null, [Security.Cryptography.DataProtectionScope]::LocalMachine))
  } else { ConvertTo-SecureString $access.token -AsPlainText -Force | ConvertFrom-SecureString }
  [IO.File]::WriteAllText((Join-Path $folder 'config.json'), (ConvertTo-Json @{ server = $server; token = $token; startup = $startup }), $utf8)
  if (!$test -and $boot) {
    if ($existing) { Stop-ScheduledTask -InputObject $existing }
    $null = Register-ScheduledTask -TaskName $taskName -TaskPath '\' -Action $action -Trigger $trigger -Principal $account -Settings $settings -Force
    Start-ScheduledTask -TaskName $taskName -TaskPath '\'
    $old = Join-Path ([Environment]::GetFolderPath('Startup')) 'Primos - Impressora.lnk'
    if (Test-Path -LiteralPath $old) {
      $previous = (New-Object -ComObject WScript.Shell).CreateShortcut($old)
      if ($previous.Arguments.Contains((Join-Path $env:LOCALAPPDATA 'Primos-Impressao\agente.ps1'))) { Remove-Item -LiteralPath $old }
    }
  } elseif (!$test) {
    Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" |
      Where-Object { $_.CommandLine -and $_.CommandLine.Contains($main) } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut(
      (Join-Path ([Environment]::GetFolderPath('Startup')) 'Primos - Impressora.lnk'))
    $shortcut.TargetPath = $exe
    $shortcut.Arguments = $arguments
    $shortcut.WindowStyle = 7
    $shortcut.Save()
    Start-Process $exe -ArgumentList $arguments -WindowStyle Hidden
  }
  Write-Host "Pronto. $($access.name) instalado. Confira a conexão e teste a impressora em Gestão > Impressoras." -ForegroundColor Green
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
}
