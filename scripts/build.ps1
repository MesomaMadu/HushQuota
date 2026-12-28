$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot)
$env:Path = "$HOME\.cargo\bin;$PWD\.tools;$PWD\.tools\w64devkit\bin;$env:Path"
if (Test-Path .tools/w64devkit/bin/gcc.exe) {
    # This GCC distribution includes the unwind symbols in libgcc itself.
    New-Item -ItemType Directory -Force .tools/link | Out-Null
    'INPUT(-lgcc)' | Set-Content .tools/link/libgcc_eh.a -Encoding ascii
    $env:LIBRARY_PATH = "$PWD\.tools\link"
}
$env:CARGO_BUILD_JOBS = '3'
stellar contract build
exit $LASTEXITCODE
