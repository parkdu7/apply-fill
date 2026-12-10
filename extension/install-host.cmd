@echo off
rem Registers the native messaging host for Chrome (HKCU, no admin needed).
rem Run this by double-clicking it in File Explorer, NOT from inside the Claude desktop app:
rem the app is a packaged (MSIX) app, so registry writes made from its terminal are
rem virtualized and Chrome cannot see them.
chcp 65001 >nul
cd /d "%~dp0"
call npm run install-host
echo.
echo Done. Go back to Chrome, open the CareerLog panel and press the re-check button.
pause
