@echo off
rem MargSutra: one-click start for evaluators (Windows).
rem First run: makes a Python environment in .venv and installs requirements.txt (a few minutes, needs the internet once).
rem Every run: starts the review app and opens it in the browser. Everything else runs on this machine.
rem Optional: start.bat 8010   (another port)
setlocal
cd /d "%~dp0"
set "PORT=%~1"
if "%PORT%"=="" set "PORT=8000"

if exist ".venv\Scripts\python.exe" goto run

echo Setting up MargSutra for the first time...
set "PY="
where py >nul 2>nul && (py -3.12 -c "import sys" >nul 2>nul && set "PY=py -3.12")
if not defined PY (where py >nul 2>nul && (py -3 -c "import sys; assert sys.version_info >= (3, 11)" >nul 2>nul && set "PY=py -3"))
if not defined PY (where python >nul 2>nul && (python -c "import sys; assert sys.version_info >= (3, 11)" >nul 2>nul && set "PY=python"))
if not defined PY (
  echo Python 3.11 or newer is needed. Install it from https://www.python.org/downloads/ and run start.bat again.
  pause
  exit /b 1
)
%PY% -m venv .venv || (echo Could not create the Python environment. & pause & exit /b 1)
".venv\Scripts\python.exe" -m pip install --upgrade pip >nul
".venv\Scripts\python.exe" -m pip install -r requirements.txt || (echo Installing the requirements failed. & pause & exit /b 1)

:run
echo.
echo MargSutra is starting at http://localhost:%PORT%
echo Put the DPR files in data\ (see README) or create a project in the app and drop the files there.
echo Close this window to stop the app.
echo.
if not defined MARGSUTRA_NO_BROWSER start "" /b cmd /c "timeout /t 3 /nobreak >nul & start "" http://localhost:%PORT%"
".venv\Scripts\python.exe" -m uvicorn src.web:app --host 127.0.0.1 --port %PORT%
if errorlevel 1 (
  echo.
  echo The app stopped with an error. If port %PORT% is busy, run: start.bat 8010
  pause
)
