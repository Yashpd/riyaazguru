@echo off
rem Starts RiyaazGuru on this laptop and opens it in your browser.
cd /d "%~dp0"
start "" http://localhost:8765/
python -m http.server 8765 --bind 127.0.0.1
