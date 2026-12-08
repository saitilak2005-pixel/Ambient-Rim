@echo off
setlocal
cd /d "%~dp0"
title Ambient Rim Visualizer - Launcher

echo ==================================================
echo   Ambient Rim Visualizer (.NET 8.0 WPF)
echo ==================================================
echo.

where dotnet >nul 2>&1
if errorlevel 1 (
    echo [!] The .NET 8.0 SDK is not installed on this PC yet.
    echo.
    where winget >nul 2>&1
    if not errorlevel 1 (
        echo Attempting to install .NET 8.0 SDK via winget...
        winget install --id Microsoft.DotNet.SDK.8 --accept-source-agreements --accept-package-agreements
        echo.
        echo Please close this window and double-click Run-AmbientRim.bat again after installation finishes.
        pause
        exit /b 0
    ) else (
        echo Opening the official Microsoft .NET 8.0 SDK download page...
        start "" "https://dotnet.microsoft.com/download/dotnet/8.0"
        echo Install the ".NET 8.0 SDK (x64)", then double-click Run-AmbientRim.bat again.
        pause
        exit /b 1
    )
)

echo Checking .NET 8.0 SDK...
dotnet --list-sdks | findstr /b "8." >nul 2>&1
if errorlevel 1 (
    echo [!] .NET is installed, but the .NET 8.0 SDK was not found.
    echo Opening the official Microsoft .NET 8.0 SDK download page...
    start "" "https://dotnet.microsoft.com/download/dotnet/8.0"
    pause
    exit /b 1
)

echo Restoring packages and launching Ambient Rim...
echo (First run takes ~15 seconds to compile; keep playing music in Spotify, Apple Music, or YouTube!)
echo.
dotnet run -c Release

if errorlevel 1 (
    echo.
    echo [!] Launch failed. See the message above for details.
    pause
)
endlocal
