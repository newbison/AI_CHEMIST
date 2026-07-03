@echo off
title FORGE AI - Starting...

echo.
echo ==========================================
echo   FORGE AI - R&D Intelligence
echo   Starting Backend + Frontend + Browser
echo ==========================================
echo.

cd /d "%~dp0"

:: --- Backend (FastAPI :8001) ---
echo [1/3] Starting Backend on port 8001...
start "FORGE-Backend" cmd /c "cd /d webapp\backend && uvicorn main:app --host 127.0.0.1 --port 8001 --reload"

:: --- Frontend (Vite :5173) ---
echo [2/3] Starting Frontend on port 5173...
start "FORGE-Frontend" cmd /c "cd /d webapp\frontend && npm run dev"

:: --- Wait then open browser ---
echo [3/3] Waiting for services (up to 60s)...
echo.

:: Simple polling via PowerShell - keep it on ONE line to avoid encoding issues
powershell -Command "for($i=0;$i -lt 60;$i++){try{$b=(irm 'http://127.0.0.1:8001/api/health' -TimeoutSec 2 -UseBasicParsing).StatusCode;$f=(irm 'http://127.0.0.1:5173' -TimeoutSec 2 -UseBasicParsing).StatusCode;if($b -eq 200 -and $f -eq 200){Start-Process 'http://127.0.0.1:5173';exit}}catch{};Start-Sleep 1}"

echo.
echo ------------------------------------------
echo   Backend : http://127.0.0.1:8001
echo   Frontend: http://127.0.0.1:5173
echo   API Docs: http://127.0.0.1:8001/docs
echo ------------------------------------------
echo   Close this window - servers keep running
echo.
pause
