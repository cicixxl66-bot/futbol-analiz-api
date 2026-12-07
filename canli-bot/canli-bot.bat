@echo off
cd /d "%~dp0"
title Canli Bot
color 0E
echo ========================================
echo    CANLI BOT BASLIYOR...
echo ========================================
if not exist ".env" copy ".env.example" ".env" >nul
if not exist "node_modules\express" (
  echo Paketler kuruluyor ^(ilk seferlik^)...
  call npm install
)
start /min cmd /c "node server.js"
timeout /t 3 /nobreak >nul
start "" "http://localhost:3100/canli"
echo Canli panel acildi: http://localhost:3100/canli
echo Bu pencereyi KAPATMA. Kapatmak icin X'e tikla.
pause
