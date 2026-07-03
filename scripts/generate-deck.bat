@echo off
chcp 65001 >nul
title FORGE AI PPT Generator
cd /d "%~dp0.."
set NODE_PATH=%APPDATA%\npm\node_modules
node scripts/create-forge-ai-deck.js
if %errorlevel% equ 0 (
    echo.
    echo PPT saved to: %CD%\ppt\
)
pause
