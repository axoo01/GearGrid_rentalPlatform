# Uploads publish\site (made by publish.ps1) to MonsterASP.NET with Web Deploy, then checks the live site.
# The Web Deploy password is read from the DEPLOY_PASSWORD environment variable, never from a parameter or file.
param(
    # The site's Web Deploy name, e.g. site12345.
    [Parameter(Mandatory)] [ValidatePattern('^site\d+$')] [string] $Site,
    # The live address, e.g. https://geargrid.runasp.net
    [Parameter(Mandatory)] [ValidatePattern('^https://[^/]+$')] [string] $Url
)
$ErrorActionPreference = 'Stop'

$source = Join-Path (Split-Path $PSScriptRoot -Parent) 'publish\site'
if (-not (Test-Path (Join-Path $source 'web.config'))) { throw 'Run scripts\publish.ps1 first.' }

$password = $env:DEPLOY_PASSWORD
if ([string]::IsNullOrEmpty($password)) { throw 'DEPLOY_PASSWORD is not set.' }
if ($password -match '[\s,"'']') { throw 'The Web Deploy password must not contain spaces, commas or quotes.' }

$msdeploy = "$env:ProgramFiles\IIS\Microsoft Web Deploy V3\msdeploy.exe", "${env:ProgramFiles(x86)}\IIS\Microsoft Web Deploy V3\msdeploy.exe" |
    Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $msdeploy) { throw 'Web Deploy (msdeploy.exe) is not installed.' }

Write-Host "Uploading to $Site..."
# DoNotDeleteRule keeps files that are only on the server: uploaded photos and the MFA keys in App_Data.
# AppOffline stops the app during the upload, because Windows locks the files of a running app.
& $msdeploy -verb:sync `
    "-source:contentPath=$source" `
    "-dest:contentPath=$Site,computerName=https://$Site.siteasp.net:8172/msdeploy.axd?site=$Site,userName=$Site,password=$password,authType=Basic,includeAcls=False" `
    -enableRule:DoNotDeleteRule -enableRule:AppOffline `
    -disableLink:AppPoolExtension -disableLink:ContentExtension -disableLink:CertificateExtension `
    -retryAttempts:3 -retryInterval:5000
if ($LASTEXITCODE -ne 0) { throw "Web Deploy failed (exit code $LASTEXITCODE)." }

Write-Host "Checking $Url..."
# The new website must be served (index.html names this build's files) and the API must reach its database.
$build = [regex]::Match((Get-Content (Join-Path $source 'wwwroot\index.html') -Raw), 'main-[\w-]+\.js').Value
if (-not $build) { throw 'No main-*.js in index.html; was the website built for production?' }
for ($attempt = 1; $attempt -le 12; $attempt++) {
    try {
        $page = Invoke-WebRequest "$Url/browse" -UseBasicParsing -TimeoutSec 30
        $api = Invoke-RestMethod "$Url/api/equipment/categories" -TimeoutSec 30
        if ($page.Content.Contains($build) -and @($api).Count -gt 0) {
            Write-Host 'The new version is live.'
            exit 0
        }
        $problem = 'the old version is still being served'
    }
    catch { $problem = $_.Exception.Message }
    Write-Host "Attempt ${attempt}: $problem"
    Start-Sleep -Seconds 10
}
throw "The upload finished, but $Url is not healthy."
