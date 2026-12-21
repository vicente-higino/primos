<# :
@echo off
title Primos - Impressora deste computador
set "PRIMOS_SETUP=%~f0"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -Command "& ([scriptblock]::Create([IO.File]::ReadAllText($env:PRIMOS_SETUP)))"
echo.
if not defined PRIMOS_AGENT_DIR pause
exit /b
#>
# Installs the print agent for the current Windows user. No administrator rights and no open ports.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$server = '@@SERVER@@'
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
  $folder = if ($test) { $env:PRIMOS_AGENT_DIR } else { Join-Path $env:LOCALAPPDATA 'Primos-Impressao' }
  $null = New-Item -ItemType Directory -Force $folder
  $main = Join-Path $folder 'agente.ps1'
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
  $token = ConvertTo-SecureString $access.token -AsPlainText -Force | ConvertFrom-SecureString
  [IO.File]::WriteAllText((Join-Path $folder 'config.json'), (ConvertTo-Json @{ server = $server; token = $token }), $utf8)
  if (!$test) {
    Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe'" |
      Where-Object { $_.CommandLine -and $_.CommandLine.Contains($main) } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
    $exe = Join-Path $PSHOME 'powershell.exe'
    $arguments = "-NoProfile -ExecutionPolicy RemoteSigned -WindowStyle Hidden -File `"$main`""
    $shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut(
      (Join-Path ([Environment]::GetFolderPath('Startup')) 'Primos - Impressora.lnk'))
    $shortcut.TargetPath = $exe
    $shortcut.Arguments = $arguments
    $shortcut.WindowStyle = 7
    $shortcut.Save()
    Start-Process $exe -ArgumentList $arguments -WindowStyle Hidden
  }
  Write-Host "Pronto. $($access.name) conectado. Escolha a impressora no computador do servidor, em Gestão > Impressoras." -ForegroundColor Green
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
}
