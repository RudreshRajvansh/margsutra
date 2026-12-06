#!/usr/bin/env sh
# MargSutra: one-command start for evaluators (Linux / macOS). Same steps as start.bat.
# First run: makes .venv and installs requirements.txt. Every run: starts the app on 127.0.0.1 and opens the browser.
# Optional: ./start.sh 8010   (another port)
set -e
cd "$(dirname "$0")"
PORT="${1:-8000}"
if [ ! -x .venv/bin/python ]; then
  echo "Setting up MargSutra for the first time..."
  PY=$(command -v python3.12 || command -v python3 || true)
  if [ -z "$PY" ] || ! "$PY" -c 'import sys; assert sys.version_info >= (3, 11)' 2>/dev/null; then
    echo "Python 3.11 or newer is needed."; exit 1
  fi
  "$PY" -m venv .venv
  .venv/bin/python -m pip install --upgrade pip >/dev/null
  .venv/bin/python -m pip install -r requirements.txt
fi
echo "MargSutra is starting at http://localhost:$PORT  (Ctrl+C stops it)"
( sleep 3; (command -v xdg-open >/dev/null && xdg-open "http://localhost:$PORT") || (command -v open >/dev/null && open "http://localhost:$PORT") || true ) &
exec .venv/bin/python -m uvicorn src.web:app --host 127.0.0.1 --port "$PORT"
