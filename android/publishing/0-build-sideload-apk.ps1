# The signed sideload APK (publishing/releases/capsule-reloaded-tv.apk), from the real game (npm run build), or from a
# ready web folder with -WebDir (for example -WebDir ..\tests\standin, the test page of android/TESTING.md).
[CmdletBinding()]
param([int]$VersionCode = 0, [string]$VersionName = '', [string]$WebDir = '', [switch]$PassThru)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '_common.ps1')
if ($WebDir) { $env:CAPSULE_WEB_DIR = (Resolve-Path -LiteralPath $WebDir).Path }
Initialize-AndroidEnvironment
New-AppSigningKey 'sideload'
$version = Reserve-Version $VersionCode $VersionName
Invoke-Gradle @('assembleSideloadRelease', "-PversionCode=$($version.Code)", "-PversionName=$($version.Name)")
$apk = Export-Artifact (Join-Path $script:AndroidDir 'app\build\outputs\apk\sideload\release\app-sideload-release.apk') "capsule-reloaded-v$($version.Name)-$($version.Code)-tv.apk"
Copy-Item -LiteralPath $apk -Destination (Join-Path $script:ReleasesDir 'capsule-reloaded-tv.apk') -Force
if ($PassThru) { [PSCustomObject]@{ Apk = $apk; Code = $version.Code; Name = $version.Name } }
