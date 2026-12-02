# Shared helpers of the numbered build, release and install scripts (from the Boom Buds TV app).
$script:PublishingDir = $PSScriptRoot
$script:AndroidDir = Split-Path -Parent $PSScriptRoot
$script:RepoDir = Split-Path -Parent $script:AndroidDir
$script:SecretsDir = Join-Path $PSScriptRoot 'secrets'
$script:ReleasesDir = Join-Path $PSScriptRoot 'releases'
$script:BasePackage = 'com.github.capsulereloaded'
# The JDKs this project's Gradle (8.14.3, with the Android Gradle Plugin 8.13) runs on: 17 to 24. Not 25.
$script:JdkMin = 17
$script:JdkMax = 24

# The major version of the JDK in a folder (from its 'release' file), or 0 when it is not a JDK.
function Get-JdkMajor([string]$JdkPath) {
    if (-not $JdkPath -or -not (Test-Path (Join-Path $JdkPath 'bin\javac.exe'))) { return 0 }
    $release = Join-Path $JdkPath 'release'
    if (-not (Test-Path $release)) { return 0 }
    foreach ($line in Get-Content $release) {
        if ($line -match '^JAVA_VERSION="?(\d+)(?:\.(\d+))?') {
            if ($Matches[1] -eq '1' -and $Matches[2]) { return [int]$Matches[2] }
            return [int]$Matches[1]
        }
    }
    return 0
}

function Resolve-Jdk {
    if (Test-Path (Join-Path $script:PublishingDir 'local-config.ps1')) {
        . (Join-Path $script:PublishingDir 'local-config.ps1')
    }
    # A JDK named on purpose must fit: say so rather than let Gradle fail on it later.
    if ($LocalJdkPath) {
        $major = Get-JdkMajor $LocalJdkPath
        if ($major -lt $script:JdkMin -or $major -gt $script:JdkMax) {
            throw "LocalJdkPath in android/publishing/local-config.ps1 is not a JDK $script:JdkMin to $script:JdkMax (found: $major): $LocalJdkPath"
        }
        return (Resolve-Path $LocalJdkPath).Path
    }
    $candidates = @($env:JAVA_HOME,
        "$env:ProgramFiles\Android\Android Studio\jbr",
        'D:\Program Files\Android\Android Studio\jbr',
        "$env:USERPROFILE\AppData\Local\Programs\Android Studio\jbr")
    $java = Get-Command java.exe -ErrorAction SilentlyContinue
    if ($java) { $candidates += Split-Path -Parent (Split-Path -Parent $java.Source) }
    # JDKs unpacked or installed in the usual places (newest first), when none of the above fits
    foreach ($root in @('D:\Tools', "$env:ProgramFiles\Eclipse Adoptium", "$env:ProgramFiles\Java", "$env:ProgramFiles\Microsoft")) {
        if ($root -and (Test-Path $root)) {
            $candidates += @(Get-ChildItem -LiteralPath $root -Directory -Filter 'jdk-*' -ErrorAction SilentlyContinue |
                Sort-Object { Get-JdkMajor $_.FullName } -Descending | ForEach-Object { $_.FullName })
        }
    }
    foreach ($candidate in $candidates) {
        $major = Get-JdkMajor $candidate
        if ($major -ge $script:JdkMin -and $major -le $script:JdkMax) { return (Resolve-Path $candidate).Path }
    }
    throw "JDK not found. Install a JDK $script:JdkMin to $script:JdkMax (Temurin 21, or Android Studio) or set LocalJdkPath in android/publishing/local-config.ps1 (see example)."
}

function Resolve-AndroidSdk {
    if (Test-Path (Join-Path $script:PublishingDir 'local-config.ps1')) {
        . (Join-Path $script:PublishingDir 'local-config.ps1')
    }
    foreach ($candidate in @($LocalSdkPath, $env:ANDROID_HOME, $env:ANDROID_SDK_ROOT,
        "$env:LOCALAPPDATA\Android\Sdk", "$env:USERPROFILE\AppData\Local\Android\Sdk")) {
        if ($candidate -and (Test-Path (Join-Path $candidate 'platform-tools\adb.exe'))) {
            return (Resolve-Path $candidate).Path
        }
    }
    throw 'Android SDK not found. Install it using Android Studio, or set LocalSdkPath in android/publishing/local-config.ps1 (see example).'
}

function Resolve-PlayServiceAccount {
    if (Test-Path (Join-Path $script:PublishingDir 'local-config.ps1')) {
        . (Join-Path $script:PublishingDir 'local-config.ps1')
    }
    # Reuse an authorized existing credential without copying its private key.
    $candidate = if ($env:PLAY_SERVICE_ACCOUNT_FILE) { $env:PLAY_SERVICE_ACCOUNT_FILE }
        elseif ($LocalPlayServiceAccountPath) { $LocalPlayServiceAccountPath }
        else { Join-Path $script:SecretsDir 'play-service-account.json' }
    if (-not [IO.Path]::IsPathRooted($candidate)) {
        throw 'The Play service-account path must be absolute.'
    }
    return [IO.Path]::GetFullPath($candidate)
}

function Resolve-PlayTracks([string[]]$RequestedTracks = @()) {
    if (Test-Path (Join-Path $script:PublishingDir 'local-config.ps1')) {
        . (Join-Path $script:PublishingDir 'local-config.ps1')
    }
    $selected = if ($RequestedTracks.Count -gt 0) { $RequestedTracks }
        elseif ($env:PLAY_TRACKS) { @($env:PLAY_TRACKS) }
        elseif ($env:PLAY_TRACK) { @($env:PLAY_TRACK) }
        elseif ($LocalPlayTracks) { @($LocalPlayTracks) }
        else { @('alpha') }
    return @($selected | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } |
        Where-Object { $_ } | Select-Object -Unique)
}

# JAVA_HOME, ANDROID_HOME and PATH for this PowerShell window, and what the web build needs. Also the way to get
# a window in which gradlew.bat runs by hand:  . android\publishing\_common.ps1; Initialize-AndroidEnvironment
function Initialize-AndroidEnvironment {
    $env:JAVA_HOME = Resolve-Jdk
    $env:ANDROID_HOME = Resolve-AndroidSdk
    $env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
    $env:Path = "$env:JAVA_HOME\bin;$env:ANDROID_HOME\platform-tools;$env:Path"
    Write-Host "JDK: $env:JAVA_HOME"
    Write-Host "SDK: $env:ANDROID_HOME"
    if ($env:CAPSULE_WEB_DIR) {
        # A ready web folder is packaged as it is (android/app/build.gradle): no npm needed.
        Write-Host "Web: $env:CAPSULE_WEB_DIR (packaged as it is, no npm run build)"
        return
    }
    # Gradle builds the game itself with the repository's `npm run build`.
    if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) {
        throw 'Node.js (with npm) is required to build the game. Install Node 22 or later.'
    }
    if (-not (Test-Path (Join-Path $script:RepoDir 'node_modules'))) {
        Push-Location $script:RepoDir
        try { Invoke-Checked 'npm.cmd' @('ci') } finally { Pop-Location }
    }
}

function Invoke-Checked([string]$FilePath, [string[]]$Arguments) {
    $previousPreference = $ErrorActionPreference
    try {
        # Native warnings on stderr are not failures in Windows PowerShell 5.1.
        $ErrorActionPreference = 'Continue'
        & $FilePath @Arguments | Out-Host
        $result = $LASTEXITCODE
    } finally { $ErrorActionPreference = $previousPreference }
    if ($result -ne 0) { throw "$(Split-Path -Leaf $FilePath) failed (exit $result)." }
}

function Invoke-Gradle([string[]]$Arguments) {
    Push-Location $script:AndroidDir
    try { Invoke-Checked (Join-Path $script:AndroidDir 'gradlew.bat') ($Arguments + @('--console=plain')) }
    finally { Pop-Location }
}

function Read-Version {
    $values = @{}
    Get-Content (Join-Path $script:AndroidDir 'version.properties') | ForEach-Object {
        if ($_ -match '^\s*(versionCode|versionName)\s*=\s*(.+?)\s*$') { $values[$Matches[1]] = $Matches[2] }
    }
    if (-not $values.versionName -or -not $values.versionCode) { throw 'android/version.properties needs versionName and versionCode.' }
    return $values
}

# Every build gets a version code above the last one (kept in secrets/release-state.json), so that a newer APK
# always installs over the one on the TV. Play does not accept a code twice either.
function Reserve-Version([int]$RequestedCode = 0, [string]$RequestedName = '') {
    $version = Read-Version
    $stateFile = Join-Path $script:SecretsDir 'release-state.json'
    $lastCode = 0
    if (Test-Path $stateFile) { $lastCode = [int](Get-Content $stateFile -Raw | ConvertFrom-Json).lastVersionCode }
    if ($RequestedCode -gt 0) {
        if ($RequestedCode -le $lastCode) { throw "VersionCode must exceed the last reserved code ($lastCode). Use a new code; Play does not allow reuse." }
        $code = $RequestedCode
    } else { $code = [math]::Max([int]$version.versionCode, $lastCode + 1) }
    if ($code -gt 2100000000) { throw 'VersionCode exceeds the Google Play limit.' }
    $name = if ($RequestedName) { $RequestedName } else { $version.versionName }
    if ($name -notmatch '^[0-9A-Za-z][0-9A-Za-z._-]{0,49}$') { throw 'VersionName must be a short filename-safe version such as 1.0.0.' }
    New-Item -ItemType Directory -Path $script:SecretsDir -Force | Out-Null
    @{ lastVersionCode = $code; versionName = $name; reservedAtUtc = [DateTime]::UtcNow.ToString('o') } |
        ConvertTo-Json | Set-Content -LiteralPath $stateFile -Encoding UTF8
    return @{ Code = $code; Name = $name }
}

function Export-Artifact([string]$Source, [string]$Name) {
    if (-not (Test-Path -LiteralPath $Source)) { throw "Build did not create the expected artifact: $Source" }
    New-Item -ItemType Directory -Path $script:ReleasesDir -Force | Out-Null
    $destination = Join-Path $script:ReleasesDir $Name
    Copy-Item -LiteralPath $Source -Destination $destination -Force
    $sha256 = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
    [IO.File]::WriteAllText("$destination.sha256", "$sha256  $Name`n", [Text.UTF8Encoding]::new($false))
    Write-Host "Created: $destination" -ForegroundColor Green
    return $destination
}

# The app's own signing keys, made once (never overwritten) in secrets/, which git ignores: 'sideload' for APKs,
# 'upload' for Google Play (Play re-signs with the app signing key it keeps).
function New-AppSigningKey([ValidateSet('sideload','upload')][string]$Kind) {
    $keyFile = Join-Path $script:SecretsDir "$Kind.keystore"
    $propsFile = Join-Path $script:SecretsDir $(if ($Kind -eq 'upload') { 'keystore.properties' } else { 'sideload.properties' })
    if ((Test-Path $keyFile) -or (Test-Path $propsFile)) {
        if ((Test-Path $keyFile) -and (Test-Path $propsFile)) { Write-Host "$Kind signing key already exists; keeping it."; return }
        throw "Incomplete $Kind signing files in secrets/. Restore the missing file from backup. Existing files are never overwritten."
    }
    New-Item -ItemType Directory -Path $script:SecretsDir -Force | Out-Null
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $secret = [Convert]::ToBase64String($bytes)
    $alias = "capsule-$Kind"
    $env:CAPSULE_TEMP_SIGNING_PASSWORD = $secret
    try {
        Invoke-Checked (Join-Path (Resolve-Jdk) 'bin\keytool.exe') @(
            '-genkeypair', '-noprompt', '-storetype', 'PKCS12', '-keystore', $keyFile,
            '-alias', $alias, '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000',
            '-dname', 'CN=Capsule', '-storepass:env', 'CAPSULE_TEMP_SIGNING_PASSWORD',
            '-keypass:env', 'CAPSULE_TEMP_SIGNING_PASSWORD')
        $properties = "# Private per-app signing configuration. Back up this directory securely.`nstoreFile=$Kind.keystore`nstorePassword=$secret`nkeyAlias=$alias`nkeyPassword=$secret`n"
        [IO.File]::WriteAllText($propsFile, $properties, [Text.UTF8Encoding]::new($false))
    } finally {
        Remove-Item Env:\CAPSULE_TEMP_SIGNING_PASSWORD -ErrorAction SilentlyContinue
        $secret = $null
    }
    Write-Host "Created private $Kind signing files in android/publishing/secrets/. Back up both files securely." -ForegroundColor Green
}
