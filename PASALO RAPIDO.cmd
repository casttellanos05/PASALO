@echo off
title Pasalo Rapido
cd /d "%~dp0"
start "" /min cmd /c "timeout /t 2 >nul & start http://localhost:8405"
node rapido\servidor.cjs
pause
