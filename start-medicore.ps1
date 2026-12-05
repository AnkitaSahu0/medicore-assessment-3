# Launch MediCore (API :4000, FastAPI Analytics :8000, Next.js Web :3000)
Write-Host "Starting MediCore platform services..." -ForegroundColor Cyan

if (Test-Path "apps/web/.next/static") {
  New-Item -ItemType Directory -Force -Path "apps/web/.next/standalone/apps/web/.next" | Out-Null
  Copy-Item -Recurse -Force "apps/web/.next/static" "apps/web/.next/standalone/apps/web/.next/static" -ErrorAction SilentlyContinue
}

$env:PORT = "3000"
$env:HOSTNAME = "127.0.0.1"

$api = Start-Process -FilePath "node" -ArgumentList "apps/api/dist/server.js" -PassThru -NoNewWindow
$analytics = Start-Process -FilePath "python" -ArgumentList "-m uvicorn app.main:app --host 127.0.0.1 --port 8000" -WorkingDirectory "services/analytics" -PassThru -NoNewWindow
$web = Start-Process -FilePath "node" -ArgumentList "apps/web/.next/standalone/apps/web/server.js" -PassThru -NoNewWindow

Write-Host "MediCore Web:       http://localhost:3000" -ForegroundColor Green
Write-Host "MediCore API:       http://localhost:4000/api/v1" -ForegroundColor Green
Write-Host "Swagger API Docs:   http://localhost:4000/api/v1/docs" -ForegroundColor Green
Write-Host "FastAPI Analytics:  http://localhost:8000/docs" -ForegroundColor Green
Write-Host "Press Ctrl+C to stop all services."

try {
  Wait-Process -Id $api.Id, $analytics.Id, $web.Id
} finally {
  Stop-Process -Id $api.Id, $analytics.Id, $web.Id -ErrorAction SilentlyContinue
}
