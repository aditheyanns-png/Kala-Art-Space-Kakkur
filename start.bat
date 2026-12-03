@echo off
cd /d "%~dp0"
echo Starting Kala Art Space Kakkur Student & Fee Manager...
start "" "http://127.0.0.1:3456"
node --no-warnings server.js
pause
