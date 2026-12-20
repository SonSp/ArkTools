@echo off
chcp 65001 >nul
cd /d "%~dp0"

if not exist ".venv\Scripts\python.exe" (
    echo [ArkTools] Virtual environment not found. Please run setup.cmd first.
    pause
    exit /b 1
)

echo [ArkTools] Installing PyInstaller...
".venv\Scripts\pip.exe" install pyinstaller

echo [ArkTools] Building single-file ArkTools.exe...
".venv\Scripts\pyinstaller.exe" ^
    --noconfirm ^
    --clean ^
    --onefile ^
    --windowed ^
    --name ArkTools ^
    --icon "assets\icon.ico" ^
    --collect-all webview ^
    --collect-all clr_loader ^
    --collect-all pythonnet ^
    --collect-submodules uvicorn ^
    --add-data "static;static" ^
    --add-data "assets;assets" ^
    --add-data "settings.example.json;." ^
    app.py

echo.
echo [ArkTools] Build finished: dist\ArkTools.exe
pause
