@echo off
setlocal
cd /d "%~dp0"
title Ambient Rim Visualizer - Build Single .exe

echo ==================================================
echo   Building Standalone AmbientVisualizer.exe
echo ==================================================
echo.

where dotnet >nul 2>&1
if errorlevel 1 (
    echo [!] Please install the .NET 8.0 SDK first:
    echo     https://dotnet.microsoft.com/download/dotnet/8.0
    start "" "https://dotnet.microsoft.com/download/dotnet/8.0"
    pause
    exit /b 1
)

dotnet publish -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true -o "%~dp0dist"
if errorlevel 1 (
    echo.
    echo [!] Build failed. See the error above.
    pause
    exit /b 1
)

echo.
echo [OK] Built successfully! Opening the dist folder with AmbientVisualizer.exe...
explorer "%~dp0dist"
pause
endlocal
