@echo off
:: Allows correct display of special characters
chcp 65001 >nul
title Launching Application
color 0A

echo =======================================================
echo      Launching the application...
echo =======================================================
echo.

:: 1. Search for the correct Python command
set "PYTHON_CMD="

py --version >nul 2>&1
if %errorlevel% equ 0 (
    set "PYTHON_CMD=py"
    goto :python_found
)

python --version >nul 2>&1
if %errorlevel% equ 0 (
    set "PYTHON_CMD=python"
    goto :python_found
)

python3 --version >nul 2>&1
if %errorlevel% equ 0 (
    set "PYTHON_CMD=python3"
    goto :python_found
)

color 0C
echo [CRITICAL ERROR] Python is not installed on this computer!
echo Please download Python from python.org and check "Add Python to PATH" during installation.
pause
exit /b 1

:python_found
echo [INFO] Python found successfully.
echo.

:: 2. Check and install dependencies
if exist "requirements.txt" (
    echo [INFO] Checking dependencies...
    %PYTHON_CMD% -m pip install -r requirements.txt
    if %errorlevel% neq 0 (
        color 0C
        echo [ERROR] A problem occurred while installing dependencies.
        pause
        exit /b 1
    )
    echo [OK] All dependencies are ready.
)

echo.
echo =======================================================
echo      Starting the program...
echo =======================================================
echo.

:: 3. Automatically open the web browser!
echo [INFO] Opening your web browser...
start http://localhost:5000

:: 4. Launch the main application
%PYTHON_CMD% app.py

if %errorlevel% neq 0 (
    color 0C
    echo.
    echo [ERROR] The application closed unexpectedly.
    pause
)
