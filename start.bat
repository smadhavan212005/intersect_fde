@echo off
rem Starts Beat on Windows, even without Node.js. Double-click this file, or run: start.bat
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1"
if errorlevel 1 pause
