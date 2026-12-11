@echo off
TITLE Enterprise Log Intelligence Platform - Multi-Process Launcher
echo =======================================================================
echo     Enterprise Log Intelligence & Observability Platform (Windows)
echo =======================================================================
echo.
echo Starting all microservices and background workers in separate windows...
echo.

:: 1. Start 5 Microservices (Ports 4001-4005)
start "Microservices (4001-4005)" cmd /k "node scripts/start-microservices.js"

:: 2. Start Log Collector (Kafka -> Elasticsearch & Redis)
start "Log Collector & ES Ingestion" cmd /k "node services/log-collector/index.js"

:: 3. Start Anomaly Detection Engine (Z-Score)
start "Z-Score Anomaly Engine" cmd /k "node anomaly-engine/index.js"

:: 4. Start Alert Service & Webhook Dispatcher
start "Alert Service & Webhooks" cmd /k "node alert-service/index.js"

:: 5. Start API Gateway (Port 5000)
start "Express API Gateway (Port 5000)" cmd /k "node api-gateway/server.js"

:: 6. Start React Frontend Dashboard (Port 3001)
start "React Observability Dashboard (Port 3001)" cmd /k "npm --prefix frontend run dev"

echo.
echo =======================================================================
echo   All 6 services launched successfully!
echo   Observability Dashboard: http://localhost:3001
echo   API Gateway Health:     http://localhost:5000/health
echo =======================================================================
echo.
pause
