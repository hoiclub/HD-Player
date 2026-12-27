@echo off
chcp 65001 >nul
setlocal EnableExtensions
set CSC_IDENTITY_AUTO_DISCOVERY=false
cd /d "%~dp0"

echo ============================================================
echo   HD Player - Dong goi file .exe sieu gon (Windows 11 x64)
echo   (Meo: Khong bam chuot vao trong cua so CMD khi dang chay)
echo ============================================================
echo.

where node >nul 2>&1 || goto :no_node
where npm >nul 2>&1 || goto :no_node

echo [1/4] Chuan bi thu vien web toi gian (tiet kiem dung luong mang)...
if exist "%~dp0electron\dist" rmdir /s /q "%~dp0electron\dist"
if exist "%~dp0release\HD-Player-Setup-*.exe" del /f /q "%~dp0release\HD-Player-Setup-*.exe"
node "%~dp0electron\prepare-web-stage.cjs" || goto :build_error

pushd "%~dp0electron\.web-stage" || goto :build_error
if exist "node_modules\vite\bin\vite.js" if exist "node_modules\@huggingface\transformers\package.json" if exist "node_modules\mpegts.js\package.json" if exist "node_modules\@rolldown\binding-win32-x64-msvc\package.json" (
    echo   - Da co san thu vien web trong bo nho dem, bo qua tai lai.
) else (
    if exist "package-lock.json" del /f /q "package-lock.json"
    call npm --prefix "%~dp0electron\.web-stage" install --prefer-offline --legacy-peer-deps --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=15000 --fetch-retry-maxtimeout=60000 --loglevel=warn || goto :build_error_popd
)
if not exist "node_modules\vite\bin\vite.js" goto :build_error_popd

echo.
echo [2/4] Bien dich giao dien ung dung HD Player...
call npm --prefix "%~dp0electron\.web-stage" run build
if errorlevel 1 (
    echo   - Phat hien loi bien dich, dang tu dong sua thu vien va thu lai...
    if exist "package-lock.json" del /f /q "package-lock.json"
    if exist "node_modules" rmdir /s /q "node_modules"
    call npm --prefix "%~dp0electron\.web-stage" install --legacy-peer-deps --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=15000 --fetch-retry-maxtimeout=60000 --loglevel=warn || goto :build_error_popd
    call npm --prefix "%~dp0electron\.web-stage" run build || goto :build_error_popd
)
if not exist "dist\index.html" goto :build_error_popd
popd

echo.
echo [3/4] Chuan bi du lieu va cong cu dong goi Electron...
node "%~dp0electron\prepare-web-stage.cjs" --copy-dist || goto :build_error

pushd "%~dp0electron" || goto :build_error
if exist "node_modules\electron-builder\out\cli\cli.js" (
    echo   - Da co san electron-builder, bo qua tai lai.
) else (
    call npm --prefix "%~dp0electron" install --prefer-offline --legacy-peer-deps --no-audit --no-fund --fetch-retries=5 --fetch-retry-mintimeout=15000 --fetch-retry-maxtimeout=60000 --loglevel=warn || goto :build_error_popd
)
if not exist "node_modules\electron-builder\out\cli\cli.js" goto :build_error_popd

echo.
echo [4/4] Dang nen toi da va xuat file .exe vao thu muc release...
call npm --prefix "%~dp0electron" run dist || goto :build_error_popd
popd

echo.
echo ============================================================
echo   HOAN TAT! Da tao file .exe gon nhe thanh cong!
echo   Thu muc chua file: %~dp0release
echo   - HD-Player-Setup-2.1.1-win64.exe (Bo cai dat Windows 11 moi nhat)
echo ============================================================
echo.
if exist "%~dp0release" start "" "%~dp0release"
pause
exit /b 0

:no_node
echo [LOI] May tinh chua cai dat Node.js.
echo Vui long tai va cai Node.js LTS tai: https://nodejs.org
echo Sau khi cai xong, hay chay lai file build-exe.bat nay.
echo.
pause
exit /b 1

:build_error_popd
popd

:build_error
echo.
echo [LOI] Qua trinh dong goi gap su co. Vui long kiem tra thong bao phia tren.
echo.
pause
exit /b 1
