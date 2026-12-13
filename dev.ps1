# Runs in: PowerShell (Windows). Starts the API and web dev servers in two new windows.
$root = $PSScriptRoot
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\api'; .venv\Scripts\python -m uvicorn app.main:app --reload --port 8000"
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$root\web'; npm run dev"
Write-Host "API -> http://127.0.0.1:8000/health   Web -> http://localhost:5173"
