@echo off
rem Opens FinanceOS on Windows. Keep the window open while you use it.
setlocal
title FinanceOS
cd /d "%~dp0"

rem Opened from inside the ZIP, Windows brings this file along but not the others.
if not exist "bin\financeos.mjs" goto not_unzipped

set "PATH=%PATH%;%ProgramFiles%\nodejs"
where node >nul 2>nul
if errorlevel 1 goto no_node

node "bin\financeos.mjs" %*
if errorlevel 1 goto failed
exit /b 0

:not_unzipped
echo.
echo FinanceOS has to be unzipped first. Right-click the ZIP file you downloaded,
echo choose Extract All, then open Start FinanceOS in the new folder.
goto failed

:no_node
echo.
echo FinanceOS needs Node.js, which is free.
echo.
echo   1. Press any key to open nodejs.org.
echo   2. Scroll down and click the green Windows Installer button.
echo   3. Open the file it downloads and keep the suggested settings.
echo   4. Open Start FinanceOS again.
pause >nul
start "" "https://nodejs.org/en/download"
exit /b 1

:failed
echo.
echo Press any key to close this window.
pause >nul
exit /b 1
