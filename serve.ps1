# Havenland on one localhost (PowerShell, Windows): builds the web app, then serves it and the
# API together on one port (default 8080). Your data stays in data\ (or $env:HAVENLAND_DATA_DIR).
#   .\serve.ps1            build and serve on http://localhost:8080
#   .\serve.ps1 -Port 9000 -NoBuild
param([int]$Port = 8080, [switch]$NoBuild)
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
if (-not $NoBuild) {
    Push-Location "$root\web"
    npm run build
    if ($LASTEXITCODE -ne 0) { Pop-Location; throw "The web build failed" }
    Pop-Location
}
Push-Location "$root\api"
Write-Host "Havenland on http://localhost:$Port"
& .\.venv\Scripts\python.exe -m uvicorn app.serve:app --port $Port
Pop-Location
