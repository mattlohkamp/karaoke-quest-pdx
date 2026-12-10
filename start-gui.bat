@echo off
rem Double-click to start the karaoke-quest-pdx app. It opens http://localhost:5178/ in your browser.
rem Close this window (or press Ctrl+C) to stop the app.
rem %~dp0 = this file's own folder, so it works on either PC whatever the drive/path.
cd /d "%~dp0"
title karaoke-quest-pdx

if not exist node_modules (
    echo === npm install ===
    call npm install
)

call npm run gui
if errorlevel 1 (
    echo.
    echo The app stopped with an error - see above. Press a key to close.
    pause >nul
)
