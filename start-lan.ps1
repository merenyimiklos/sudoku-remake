param([Parameter(Mandatory=$true)][ipaddress]$Address)
Set-Location $PSScriptRoot
$env:HOST=$Address.IPAddressToString
$env:PORT='4173'
if (!(Test-Path dist/index.html)) {
    npm.cmd run build
    if ($LASTEXITCODE) {exit $LASTEXITCODE}
}
Write-Output "http://$($env:HOST):4173/"
node server.js