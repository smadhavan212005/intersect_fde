# Starts Beat on Windows, even if Node.js is not installed. Run it through start.bat.
#
# If this machine has Node.js 20 or newer it is used. If not, the official Node.js 22 is downloaded into the
# ".node" folder inside this project (about 30 MB, checked against the published checksum). Nothing is installed
# on the system and no admin rights are needed. Then `npm start` does the rest.
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$need = 20
$have = 0
if (-not $env:BEAT_FORCE_PORTABLE_NODE -and (Get-Command node -ErrorAction SilentlyContinue)) {
  try { $have = [int](& node -p "process.versions.node.split('.')[0]") } catch { $have = 0 }
}

if ($have -lt $need) {
  $nodeDir = Join-Path $PSScriptRoot '.node'
  $nodeExe = Join-Path $nodeDir 'node.exe'
  $ok = $false
  if (Test-Path $nodeExe) { try { $ok = ([int](& $nodeExe -p "process.versions.node.split('.')[0]")) -ge $need } catch { $ok = $false } }
  if (-not $ok) {
    $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
    $line = 'https://nodejs.org/dist/latest-v22.x'
    Write-Host "Node.js $need or newer was not found, so Beat is downloading its own copy."
    Write-Host 'It goes into the .node folder here. Nothing is installed on your system.'
    $ProgressPreference = 'SilentlyContinue'
    try { $sums = (Invoke-WebRequest "$line/SHASUMS256.txt" -UseBasicParsing).Content } catch { throw 'Could not reach nodejs.org. Check your internet connection and run start.bat again.' }
    $entry = $sums -split "`n" | Where-Object { $_ -match "node-v[\d.]+-win-$arch\.zip\s*$" } | Select-Object -First 1
    if (-not $entry) { throw "Could not find a Node.js download for win-$arch. Install Node.js from https://nodejs.org" }
    $want, $file = $entry.Trim() -split '\s+'
    $tmp = Join-Path ([IO.Path]::GetTempPath()) ("beat-node-" + [guid]::NewGuid())
    New-Item -ItemType Directory $tmp | Out-Null
    $zip = Join-Path $tmp $file
    Invoke-WebRequest "$line/$file" -OutFile $zip -UseBasicParsing
    if ((Get-FileHash $zip -Algorithm SHA256).Hash.ToLower() -ne $want.ToLower()) { throw 'The Node.js download did not match its published checksum, so it was not used.' }
    Expand-Archive $zip -DestinationPath $tmp
    if (Test-Path $nodeDir) { Remove-Item $nodeDir -Recurse -Force }
    Move-Item (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName $nodeDir
    Remove-Item $tmp -Recurse -Force
    Write-Host "Node.js ready: $(& $nodeExe -v)"
  }
  $env:Path = "$nodeDir;$env:Path"
}

& npm start
exit $LASTEXITCODE
