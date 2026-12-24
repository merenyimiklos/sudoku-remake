$ErrorActionPreference = 'Stop'
$java = $env:JAVA_HOME
if (Test-Path "$HOME\.jdks\openjdk-23.0.2\bin\jarsigner.exe") { $java = "$HOME\.jdks\openjdk-23.0.2" }
if (!(Test-Path "$java\bin\jarsigner.exe")) { throw 'Set JAVA_HOME to your JDK first.' }
$store = Join-Path $HOME '.android\sudoku-liget-upload.p12'
$bundle = Join-Path $PSScriptRoot 'android\app\build\outputs\bundle\release\app-release.aab'
$gradle = Get-Content (Join-Path $PSScriptRoot 'android/app/build.gradle') -Raw
$version = [regex]::Match($gradle, 'versionCode\s+(\d+)').Groups[1].Value
if (!$version) { throw 'No version code.' }
$out = Join-Path $PSScriptRoot "Sudoku-Liget-Play-$version.aab"
if (!(Test-Path $bundle)) { throw 'Build bundleRelease first.' }
if (!(Test-Path $store)) {
  Write-Host "Sudoku Liget - uj feltoltesi kulcs. Valassz egy eros, egyedi jelszot, es orizd meg."
  & "$java\bin\keytool.exe" -genkeypair -storetype PKCS12 -keystore $store -alias liget-upload -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Sudoku Liget Upload'
  if ($LASTEXITCODE) {throw 'Key creation failed.'}
}
Write-Host 'Alairas - add meg a feltoltesi kulcs jelszavat.'
& "$java\bin\jarsigner.exe" -keystore $store -storetype PKCS12 -signedjar $out $bundle liget-upload
if ($LASTEXITCODE) {throw 'Signing failed.'}
& "$java\bin\jarsigner.exe" -verify $out
if ($LASTEXITCODE) {throw 'Signature verification failed.'}
Write-Host "Elkeszult: $out"
Write-Host "A kulcsrol keszits biztonsagi mentest: $store"
