Write-Host "=======================================================================" -ForegroundColor Cyan
Write-Host "    Enterprise Log Intelligence & Observability Platform (PowerShell) " -ForegroundColor Cyan
Write-Host "=======================================================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Launching multi-service processes..." -ForegroundColor Green

# 1. Microservices
Start-Process powershell -ArgumentList "-NoExit", "-Command", "node scripts/start-microservices.js"
Start-Sleep -Seconds 1

# 2. Log Collector
Start-Process powershell -ArgumentList "-NoExit", "-Command", "node services/log-collector/index.js"
Start-Sleep -Seconds 1

# 3. Anomaly Engine
Start-Process powershell -ArgumentList "-NoExit", "-Command", "node anomaly-engine/index.js"
Start-Sleep -Seconds 1

# 4. Alert Service
Start-Process powershell -ArgumentList "-NoExit", "-Command", "node alert-service/index.js"
Start-Sleep -Seconds 1

# 5. API Gateway
Start-Process powershell -ArgumentList "-NoExit", "-Command", "node api-gateway/server.js"
Start-Sleep -Seconds 1

# 6. Frontend
Start-Process powershell -ArgumentList "-NoExit", "-Command", "npm --prefix frontend run dev"

Write-Host ""
Write-Host "=======================================================================" -ForegroundColor Green
Write-Host "  All services launched in separate windows!" -ForegroundColor Green
Write-Host "  Observability Dashboard: http://localhost:3001" -ForegroundColor Yellow
Write-Host "  API Gateway:             http://localhost:5000" -ForegroundColor Yellow
Write-Host "=======================================================================" -ForegroundColor Green
