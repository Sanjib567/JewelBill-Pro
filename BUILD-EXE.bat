@echo off
title Build JewelBill Pro EXE
echo ============================================
echo   JewelBill Pro - Test and Build Windows EXE
echo ============================================
echo.

echo [1/2] Running billing tests...
call npm test
if %errorlevel% neq 0 (
  echo.
  echo ERROR: Tests failed. Build cancelled.
  pause
  exit /b 1
)

echo.
echo [2/2] Building portable Windows EXE...
call npm run build
if %errorlevel% neq 0 (
  echo.
  echo ERROR: Build failed. Make sure npm install has been run and internet is available on first build.
  pause
  exit /b 1
)

echo.
echo ============================================
echo   DONE! Your app is ready in the dist folder:
echo   dist\JewelBillPro.exe
echo ============================================
pause