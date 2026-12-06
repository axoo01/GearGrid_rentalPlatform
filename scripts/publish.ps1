# Builds the website and the API into one folder and zips it, ready to upload to an IIS / ASP.NET host.
#   powershell -ExecutionPolicy Bypass -File scripts\publish.ps1
# Output: publish\geargrid.zip. It contains no secrets: those are set on the host (see DEPLOYMENT.md).
$ErrorActionPreference = 'Stop'

$root = Split-Path $PSScriptRoot -Parent
$client = Join-Path $root 'GearGrid.Client'
$out = Join-Path $root 'publish'
$site = Join-Path $out 'site'
$zip = Join-Path $out 'geargrid.zip'

function Assert-Success($step) {
    if ($LASTEXITCODE -ne 0) { throw "$step failed (exit code $LASTEXITCODE)." }
}

if (Test-Path $site) { Remove-Item $site -Recurse -Force }
if (Test-Path $zip) { Remove-Item $zip -Force }

Write-Host '1/3 Building the website...'
Push-Location $client
try {
    if (-not (Test-Path 'node_modules')) { npm.cmd ci; Assert-Success 'npm ci' }
    npm.cmd run build -- --configuration production
    Assert-Success 'Website build'
}
finally { Pop-Location }

Write-Host '2/3 Publishing the API...'
dotnet publish (Join-Path $root 'GearGrid.Api\GearGrid.Api.csproj') -c Release -o $site --nologo
Assert-Success 'API publish'

Write-Host '3/3 Combining and zipping...'
Copy-Item (Join-Path $client 'dist\GearGrid.Client\browser\*') (Join-Path $site 'wwwroot') -Recurse -Force
# The API is on the same address, so no settings are needed. This also replaces a developer's own config.json,
# which would point the live site at the wrong API.
Set-Content (Join-Path $site 'wwwroot\config.json') '{}' -Encoding ascii

# Windows' own tar writes standard zip paths; Compress-Archive in PowerShell 5.1 does not.
& "$env:SystemRoot\System32\tar.exe" -a -c -f $zip -C $site (Get-ChildItem $site -Name)
Assert-Success 'Zip'

Write-Host ("Done: {0} ({1:N1} MB)" -f $zip, ((Get-Item $zip).Length / 1MB))
