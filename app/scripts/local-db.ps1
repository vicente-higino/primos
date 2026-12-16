param([ValidateSet('start','stop')] [string]$Action = 'start')
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location (Join-Path $PSScriptRoot '..')
$cluster = Join-Path $PWD 'data/pg17'
$null = New-Item -ItemType Directory -Force data
if ($Action -eq 'stop') {
  pg_ctl -D $cluster stop
  exit
}
if (!(Test-Path $cluster)) {
  if ((Test-Path '.env') -or $env:DATABASE_URL) { throw 'Database already configured. Refusing to replace credentials.' }
  $secret = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  $admin = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
  $admin | Set-Content data/pg-admin.local -Encoding ascii
  initdb -D $cluster -U postgres --auth=scram-sha-256 --pwfile=data/pg-admin.local --encoding=UTF8 --locale=C
  Add-Content "$cluster/postgresql.conf" "listen_addresses = '127.0.0.1'"
  Add-Content "$cluster/postgresql.conf" "port = 55432"
}
if (!(Test-Path "$cluster/postmaster.pid")) {
  pg_ctl -D $cluster -l "$cluster/server.log" -w start
}
if ($admin) {
  $env:PGPASSWORD = $admin
  "CREATE ROLE primos LOGIN PASSWORD '$secret'" | psql -X -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 55432 -U postgres -d postgres
  createdb -h 127.0.0.1 -p 55432 -U postgres -O primos primos
  "DATABASE_URL=postgresql://primos:$secret@127.0.0.1:55432/primos" | Set-Content .env -Encoding ascii
}
