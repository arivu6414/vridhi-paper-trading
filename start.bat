@echo off
title Vridhi Paper Trading Platform
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is not installed or not in PATH. Please install Node.js 18+ from https://nodejs.org/
  pause
  exit /b 1
)
echo Starting Vridhi Paper Trading Platform at http://localhost:3000 ...
node server/index.js
pause
