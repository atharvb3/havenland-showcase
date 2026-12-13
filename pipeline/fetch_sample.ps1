# Runs in: PowerShell (Windows). Downloads Spark's sample landscape splat into data/splats/
# so the 3D view has something to show before your own scan exists. ~7 MB, gitignored.
$dest = Join-Path $PSScriptRoot "..\data\splats\sample-valley.spz"
if (Test-Path $dest) { Write-Host "Already have $dest"; exit 0 }
Invoke-WebRequest -Uri "https://sparkjs.dev/assets/splats/valley.spz" -OutFile $dest
Write-Host "Saved $dest"
