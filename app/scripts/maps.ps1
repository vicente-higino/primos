param([string]$Extract = "data/map-build/state.osm.pbf", [switch]$Refresh)
$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true
Set-Location (Join-Path $PSScriptRoot "..")
$work = "data/map-build"
New-Item -ItemType Directory -Force $work | Out-Null
$build = "$work/build-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory $build | Out-Null
if ($Refresh -or !(Test-Path -LiteralPath $Extract)) {
  if ($Extract -ne "data/map-build/state.osm.pbf") { throw "Missing OSM PBF file." }
  $url = "https://download.openstreetmap.fr/extracts/south-america/brazil/southeast/rio-de-janeiro"
  $expected = ((Invoke-RestMethod "$url.osm.pbf.md5") -split "\s+")[0]
  Invoke-WebRequest "$url-latest.osm.pbf" -OutFile "$build/download.pbf"
  if ((Get-FileHash "$build/download.pbf" -Algorithm MD5).Hash -ne $expected) { throw "Extract checksum mismatch." }
  Move-Item -LiteralPath "$build/download.pbf" -Destination $Extract -Force
}
if (!(Test-Path "$work/lib/osmium") -or !(Test-Path "$work/lib/shapely")) {
  py -m pip install --only-binary=:all: --target "$work/lib" osmium==4.4.0 shapely==2.2.0
}
$env:PYTHONPATH = (Resolve-Path "$work/lib").Path
py scripts/extract-map.py $Extract $build
node scripts/build-tiles.mjs $build
node scripts/build-addresses.mjs $build
New-Item -ItemType Directory "$build/maps" | Out-Null
foreach ($file in "manifest.json","streets.json","tiles","cells") {
  Move-Item -LiteralPath "$build/$file" -Destination "$build/maps"
}
Write-Output "Stop the API and activate $build/maps as app/data/maps. Keep the old directory for rollback."
