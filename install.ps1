# Apex Token Shield — Windows Bootstrapper (Interactive Scope Selection)
$ErrorActionPreference = "Stop"

$RepoUrl = "https://github.com/Mahm0ud-Wageeh/apex-token-shield.git"
$InstallHome = Join-Path $HOME ".apex-token-shield"
$LocalInstaller = if ($PSScriptRoot) { Join-Path $PSScriptRoot "install.mjs" } else { "" }

if ($LocalInstaller -and (Test-Path $LocalInstaller)) {
    node $LocalInstaller @args
} else {
    $TempClone = Join-Path ([System.IO.Path]::GetTempPath()) ("apex-token-shield-" + [Guid]::NewGuid().ToString("N"))
    try {
        git clone --depth 1 $RepoUrl $TempClone | Out-Null
        node (Join-Path $TempClone "install.mjs") @args
    } finally {
        if (Test-Path $TempClone) {
            Remove-Item -Recurse -Force $TempClone -ErrorAction SilentlyContinue
        }
    }
}

$BinDir = Join-Path $InstallHome "bin"
if (Test-Path $BinDir) {
    $UserPath = [Environment]::GetEnvironmentVariable("Path", "User")
    if ($UserPath -notlike "*$BinDir*") {
        [Environment]::SetEnvironmentVariable("Path", "$UserPath;$BinDir", "User")
        $env:Path = "$env:Path;$BinDir"
        Write-Host "[Apex Token Shield] Added $BinDir to User PATH." -ForegroundColor Green
    }
}
