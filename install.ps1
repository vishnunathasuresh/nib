# Universal Windows Installer for Tablet Controls (Blood Native + OpenTabletDriver)
param(
    [string]$Device = "",
    [switch]$SkipPlugin,
    [switch]$SkipBuild,
    [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host "==> Tablet Controls Installer (Windows)" -ForegroundColor Cyan

# 1. Load integrated devices from devices\*\device.json
$Manifests = Get-ChildItem -Path (Join-Path $Root "devices") -Filter "device.json" -Recurse | ForEach-Object {
    Get-Content $_.FullName -Raw | ConvertFrom-Json
}

$Matched = $null
if ($Device -ne "") {
    $Matched = $Manifests | Where-Object { $_.id -eq $Device } | Select-Object -First 1
    if (-not $Matched) {
        Write-Error "Device '$Device' is not integrated in devices\. Available: $($Manifests.id -join ', ')"
        exit 1
    }
} else {
    # Probe PnP USB devices for matching VID/PID
    $UsbDevices = Get-PnpDevice -Class HIDClass, USB -Status OK -ErrorAction SilentlyContinue
    foreach ($m in $Manifests) {
        $vid = $m.usb.vendorId.ToUpper()
        foreach ($pid in $m.usb.productIds) {
            $pattern = "VID_${vid}&PID_$($pid.ToUpper())"
            if ($UsbDevices | Where-Object { $_.InstanceId -like "*$pattern*" }) {
                $Matched = $m
                break
            }
        }
        if ($Matched) { break }
    }
}

if (-not $Matched) {
    Write-Host ""
    Write-Host "No integrated drawing tablet detected over USB." -ForegroundColor Yellow
    Write-Host "Integrated devices (pass -Device <slug> to install explicitly):"
    foreach ($m in $Manifests) {
        Write-Host "  - $($m.id) ($($m.name))"
    }
    Write-Host ""
    Write-Host "To add your tablet via PR, point your coding agent at skills\add-tablet-device\SKILL.md."
    exit 3
}

Write-Host "==> Matched integrated device: $($Matched.name) ($($Matched.id))" -ForegroundColor Green
if ($CheckOnly) {
    Write-Host "Status: integrated and ready to install."
    exit 0
}

# 2. Build native Blood binary
if (-not (Get-Command blood -ErrorAction SilentlyContinue)) {
    Write-Error "Blood compiler not found in PATH. See https://github.com/anomalyco/blood"
    exit 1
}

Push-Location $Root
try {
    if (-not $SkipBuild -or -not (Test-Path (Join-Path $Root "tablet-controls.exe"))) {
        Write-Host "==> Running Blood tests..."
        blood test
        Write-Host "==> Building tablet-controls.exe..."
        blood build tablet_controls.main -o (Join-Path $Root "tablet-controls.exe")
    }
    & (Join-Path $Root "tablet-controls.exe") --validate-devices
} finally {
    Pop-Location
}

# 3. Install binary, devices registry, icons, and starter settings
$InstallDir = Join-Path $env:LOCALAPPDATA "Programs\TabletControls"
$DevicesDst = Join-Path $InstallDir "devices"
$IconsDst   = Join-Path $InstallDir "icons"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null
Copy-Item -Force (Join-Path $Root "tablet-controls.exe") (Join-Path $InstallDir "tablet-controls.exe")
if (Test-Path $DevicesDst) { Remove-Item -Recurse -Force $DevicesDst }
Copy-Item -Recurse -Force (Join-Path $Root "devices") $DevicesDst
if (Test-Path (Join-Path $Root "app\assets\icons")) {
    if (Test-Path $IconsDst) { Remove-Item -Recurse -Force $IconsDst }
    Copy-Item -Recurse -Force (Join-Path $Root "app\assets\icons") $IconsDst
}

$CfgDir = Join-Path $env:APPDATA $Matched.configDirName
New-Item -ItemType Directory -Force -Path $CfgDir | Out-Null
$CfgFile = Join-Path $CfgDir "settings.json"
if (-not (Test-Path $CfgFile)) {
    Copy-Item (Join-Path $Root "examples\settings.json") $CfgFile
    Write-Host "==> Created initial settings at $CfgFile"
} else {
    Write-Host "==> Preserved existing settings at $CfgFile"
}

# 4. Build & install OpenTabletDriver filter plugin when otd + dotnet exist
if (-not $SkipPlugin -and (Get-Command otd -ErrorAction SilentlyContinue) -and (Get-Command dotnet -ErrorAction SilentlyContinue)) {
    $Csproj = Join-Path $Root "plugin\Hs610Controls.csproj"
    if (Test-Path $Csproj) {
        Write-Host "==> Building & installing OpenTabletDriver filter plugin..."
        dotnet build $Csproj -c Release -v quiet
        $TmpDir = Join-Path ([System.IO.Path]::GetTempPath()) ("otd-" + [System.Guid]::NewGuid().ToString("N"))
        New-Item -ItemType Directory -Force -Path $TmpDir | Out-Null
        try {
            $ZipPath = Join-Path $TmpDir "$($Matched.otd.pluginPackage).zip"
            Compress-Archive -Force -Path (Join-Path $Root "plugin\bin\Release\net10.0\Hs610Controls.dll") -DestinationPath $ZipPath
            otd installplugin $ZipPath
            otd enabletabletfilters $Matched.otd.tabletName $Matched.otd.filterId
            otd save-defaults
        } finally {
            Remove-Item -Recurse -Force $TmpDir -ErrorAction SilentlyContinue
        }
    }
}

Write-Host ""
Write-Host "Installed Tablet Controls for $($Matched.name)!" -ForegroundColor Green
Write-Host "  Binary:   $InstallDir\tablet-controls.exe"
Write-Host "  Settings: $CfgFile"
