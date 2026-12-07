@echo off
cd /d "%~dp0"
title Tum Maclar Canli
color 0E
echo ========================================
echo    TUM MACLAR CANLI BASLIYOR...
echo ========================================
if not exist ".env" copy ".env.example" ".env" >nul
if not exist "node_modules\ws" (
  echo Paketler kuruluyor ^(ilk seferlik^)...
  call npm install
)
start /min cmd /c "node server.js"
timeout /t 3 /nobreak >nul
start "" "http://localhost:3200/betnano"
echo Tum maclar paneli acildi: http://localhost:3200/betnano
echo Bu pencereyi KAPATMA. Kapatmak icin X'e tikla.
pause
