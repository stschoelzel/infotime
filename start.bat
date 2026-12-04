@echo off
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js fehlt. Bitte von https://nodejs.org die LTS-Version installieren und danach erneut starten.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Erster Start: installiere Abhaengigkeiten ...
  call npm ci --omit=dev
  if errorlevel 1 ( pause & exit /b 1 )
)

rem Server laeuft minimiert weiter, damit niemand das Fenster aus Versehen schliesst.
rem Selbst wenn doch: Spielzeiten haengen an der Systemuhr, einfach start.bat erneut starten.
start "Spielzeit - NICHT SCHLIESSEN" /min node server.js --open
