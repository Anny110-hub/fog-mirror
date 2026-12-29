@echo off
rem Opens Fog Mirror in its own window, on the laptop's stronger graphics chip if it has two.
setlocal
set "PORT=8080"
set "PY=%LOCALAPPDATA%\Programs\Python\Python313\python.exe"
if not exist "%PY%" set "PY=python"

netstat -ano | findstr /c:"127.0.0.1:%PORT% " | findstr LISTENING >nul
if errorlevel 1 (
  start "Fog Mirror server - close to stop" /min "%PY%" -m http.server %PORT% --bind 127.0.0.1 --directory "%~dp0."
  timeout /t 2 /nobreak >nul
)

set "BROWSER=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%BROWSER%" set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%BROWSER%" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
start "" "%BROWSER%" --app="http://localhost:%PORT%/" --user-data-dir="%USERPROFILE%\.fog-mirror-browser" --force_high_performance_gpu --no-first-run --no-default-browser-check --start-maximized
endlocal
