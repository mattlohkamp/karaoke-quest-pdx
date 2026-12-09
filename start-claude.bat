@echo off
rem Double-click to start a karaoke-quest-pdx session: latest repo, latest Claude Code, then Claude.
rem %~dp0 = this file's own folder, so it works on either PC whatever the drive/path.
cd /d "%~dp0"

echo === git pull ===
call git pull
if errorlevel 1 (
    echo.
    echo git pull failed - see above. Press a key to start Claude anyway, or close this window.
    pause >nul
)

echo.
echo === claude update ===
call claude update

echo.
call claude
