# Primos: prints on this computer's USB printers. Connects out to the restaurant server and opens no ports.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$mutex = [Threading.Mutex]::new($false, 'Local\PrimosPrintAgent')
try { if (!$mutex.WaitOne(0)) { exit } } catch [Threading.AbandonedMutexException] { }

$config = Get-Content -Raw -LiteralPath (Join-Path $PSScriptRoot 'config.json') | ConvertFrom-Json
if ($config.startup -eq 'boot') {
  # The installer restricts the machine-protected file to administrators, SYSTEM and Local Service.
  Add-Type -AssemblyName System.Security
  $token = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect(
    [Convert]::FromBase64String($config.token), $null, [Security.Cryptography.DataProtectionScope]::LocalMachine))
  $log = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Primos-Impressao.log'
  if ($env:PRIMOS_AGENT_DIR) { $log = Join-Path $PSScriptRoot 'agente.log' }
} else {
  $token = [Net.NetworkCredential]::new('', (ConvertTo-SecureString $config.token)).Password
  $log = Join-Path $PSScriptRoot 'agente.log'
}

# Connection and result lines only. Never write slip text here.
function Write-Log([string]$text) {
  if ($text -eq $script:last) { return }
  $script:last = $text
  try {
    if ((Test-Path $log) -and (Get-Item $log).Length -gt 200KB) { Remove-Item $log }
    Add-Content -LiteralPath $log -Encoding UTF8 -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + ' ' + $text)
  } catch { }
}

function Send-Primos([string]$path, $body, [int]$timeout = 15) {
  $json = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $body -Compress -Depth 5))
  Invoke-RestMethod -UseBasicParsing -Method Post -Uri "$($config.server)/api/print-agent/$path" -TimeoutSec $timeout `
    -Headers @{ Authorization = "Bearer $token" } -ContentType 'application/json; charset=utf-8' -Body $json
}

function Out-Slip([string]$payload) {
  $start = [Diagnostics.ProcessStartInfo]::new((Join-Path $PSHOME 'powershell.exe'),
    '-NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "' + (Join-Path $PSScriptRoot 'imprimir.ps1') + '"')
  $start.UseShellExecute = $false
  $start.CreateNoWindow = $true
  $start.RedirectStandardInput = $true
  $start.RedirectStandardOutput = $true
  try { $process = [Diagnostics.Process]::Start($start) } catch { return 'incompatible' }
  try {
    $bytes = [Text.Encoding]::UTF8.GetBytes($payload)
    # A script that Windows blocked is gone before reading. Its output tells what happened.
    try { $process.StandardInput.BaseStream.Write($bytes, 0, $bytes.Length); $process.StandardInput.BaseStream.Close() } catch { }
    if (!$process.WaitForExit(30000)) { $process.Kill(); if (!$process.WaitForExit(5000)) { return 'uncertain' } }
    if ($process.ExitCode -eq 0) { return 'sent' }
    # Without this line nothing went to the printer, so the server may send the slip again.
    if ($process.StandardOutput.ReadToEnd() -match 'printing') { return 'uncertain' }
    switch ($process.ExitCode) { 2 { 'incompatible' } 3 { 'offline' } 4 { 'attention' } default { 'unavailable' } }
  } catch { 'uncertain' }
  finally { $process.Dispose() }
}

$list = [DateTime]::MinValue
$info = @{ version = [int]'@@VERSION@@'; startup = $config.startup; spooler = $true }
while ($true) {
  try {
    $body = @{ info = $info }
    if ([DateTime]::UtcNow -ge $list) {
      # With the print service stopped this computer still answers, so the server can say what is wrong here.
      try { $body.queues = @(Get-Printer | Select-Object -First 50 @{ n = 'Name'; e = { [string]$_.Name } },
        @{ n = 'DriverName'; e = { [string]$_.DriverName } }, @{ n = 'PortName'; e = { [string]$_.PortName } })
        $info.spooler = $true
      } catch { $info.spooler = $false; Write-Log 'Servico de impressao parado.' }
      $list = [DateTime]::UtcNow.AddSeconds(60)
    }
    $clock = [Diagnostics.Stopwatch]::StartNew()
    $job = (Send-Primos 'poll' $body 40).job
    Write-Log 'Conectado.'
    if (!$job) {
      if ($clock.ElapsedMilliseconds -lt 1000) { Start-Sleep -Seconds 2 }
      continue
    }
    # The server hands each slip over once. Without it nothing is printed here.
    $payload = (Send-Primos "jobs/$job/take" @{}).payload
    if (!$payload) { continue }
    $result = Out-Slip $payload
    Write-Log "Via $job - $result"
    for ($try = 0; $try -lt 4; $try++) {
      try { $null = Send-Primos "jobs/$job/result" @{ result = $result } 8; break } catch { Start-Sleep -Seconds 2 }
    }
  } catch {
    $list = [DateTime]::MinValue
    $status = 0
    if ($_.Exception.Response) { $status = [int]$_.Exception.Response.StatusCode }
    if ($status -eq 401) { Write-Log 'Acesso removido. Instale novamente pelo Primos.'; Start-Sleep -Seconds 60 }
    else { Write-Log "Sem conexao. $($_.Exception.Message)"; Start-Sleep -Seconds 5 }
  }
}
