using namespace System.Security.Cryptography
using namespace System.Security.Cryptography.X509Certificates

param([string]$InterfaceAlias = 'Ethernet', [switch]$HttpDemo)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if (!(Test-Path 'dist/index.html')) { throw 'Run npm run build first.' }
$profile = Get-NetConnectionProfile -InterfaceAlias $InterfaceAlias
if ($profile.NetworkCategory -ne 'Private') { throw 'Choose a trusted private network.' }
$addresses = @(Get-NetIPAddress -InterfaceIndex $profile.InterfaceIndex -AddressFamily IPv4 -AddressState Preferred |
  Where-Object IPAddress -Match '^(10\.|192\.168\.|172\.(1[6-9]|2[0-9]|3[01])\.)')
if ($addresses.Count -ne 1) { throw 'Expected one private IPv4 address on this interface.' }
$ip = $addresses[0].IPAddress
if ($HttpDemo) {
  $PSNativeCommandUseErrorActionPreference = $true
  $database = 'primos_phone_' + [Guid]::NewGuid().ToString('N')
  $connection = @('-h','127.0.0.1','-p','55432','-U','postgres','-w')
  $admin = (Get-Content -Raw data/pg-admin.local).Trim()
  try {
    $env:PGPASSWORD = $admin
    createdb @connection -O primos $database
  } finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
  }
  try {
    $url = [UriBuilder]::new((node --env-file=.env -p 'process.env.DATABASE_URL'))
    if ($url.Host -ne '127.0.0.1' -or $url.Port -ne 55432 -or $url.UserName -ne 'primos' -or $url.Query) {
      throw 'HTTP demo requires the local db:start cluster.'
    }
    $url.Path = "/$database"
    $env:DATABASE_URL = $url.Uri.AbsoluteUri
    $env:API_HOST = $ip
    $env:API_PORT = '8088'
    node node_modules/prisma/build/index.js migrate deploy
    node server/demo.ts
    Write-Host 'HTTP DEMO ONLY. Use fictional data. Press Ctrl+C to end the session.'
    node server/index.ts --http-demo
  } finally {
    $env:PGPASSWORD = $admin
    try { dropdb @connection $database }
    finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
  }
  exit
}

$dir = New-Item -ItemType Directory -Force "data/phone-$ip"
$public = Join-Path $dir.FullName 'Primos-Phone.crt'
$env:API_HOST = $ip
$env:API_PORT = '8443'
$env:API_TLS_CERT_PATH = Join-Path $dir.FullName 'server.pem'
$env:API_TLS_KEY_PATH = Join-Path $dir.FullName 'server-key.pem'

# Issue one short-lived server certificate. Never persist the signing key.
if (!(Test-Path $public) -or !(Test-Path $env:API_TLS_CERT_PATH) -or !(Test-Path $env:API_TLS_KEY_PATH) -or
    [X509Certificate2]::new($public).NotAfter -le (Get-Date)) {
  $issuerKey = [RSA]::Create(3072)
  $serverKey = [RSA]::Create(2048)
  try {
    $start = [DateTimeOffset]::UtcNow.AddMinutes(-10)
    $end = $start.AddDays(30)
    $hash = [HashAlgorithmName]::SHA256
    $padding = [RSASignaturePadding]::Pkcs1
    $ca = [CertificateRequest]::new("CN=Primos Phone Test $ip", $issuerKey, $hash, $padding)
    $ca.CertificateExtensions.Add([X509BasicConstraintsExtension]::new($true,$true,0,$true))
    $ca.CertificateExtensions.Add([X509KeyUsageExtension]::new('KeyCertSign, CrlSign',$true))
    $ca.CertificateExtensions.Add([X509SubjectKeyIdentifierExtension]::new($ca.PublicKey,$false))
    $issuer = $ca.CreateSelfSigned($start,$end)
    $request = [CertificateRequest]::new("CN=$ip", $serverKey, $hash, $padding)
    $names = [SubjectAlternativeNameBuilder]::new()
    $names.AddIpAddress([ipaddress]::Parse($ip))
    $request.CertificateExtensions.Add($names.Build())
    $request.CertificateExtensions.Add([X509BasicConstraintsExtension]::new($false,$false,0,$true))
    $request.CertificateExtensions.Add([X509KeyUsageExtension]::new('DigitalSignature, KeyEncipherment',$true))
    $usage = [OidCollection]::new()
    $null = $usage.Add([Oid]::new('1.3.6.1.5.5.7.3.1'))
    $request.CertificateExtensions.Add([X509EnhancedKeyUsageExtension]::new($usage,$false))
    $cert = $request.Create($issuer,$start,$end,[RandomNumberGenerator]::GetBytes(16))
    Set-Content $env:API_TLS_KEY_PATH $serverKey.ExportPkcs8PrivateKeyPem() -Encoding ascii
    Set-Content $env:API_TLS_CERT_PATH $cert.ExportCertificatePem() -Encoding ascii
    [IO.File]::WriteAllBytes($public,$issuer.RawData)
  } finally {
    if ($issuer) { $issuer.Dispose() }
    $issuerKey.Dispose()
    $serverKey.Dispose()
  }
  Write-Host 'New test CA. Transfer only the .crt file to your phone over a trusted connection.'
}
Write-Host "Phone certificate: $public"
Write-Host "SHA256: $((Get-FileHash $public).Hash)"
node server/index.ts
exit $LASTEXITCODE
