@echo off
chcp 65001 >nul
title He Thong Quan Ly va Dieu Hanh Cong Viec Cap Phong
cd /d "%~dp0"

echo ====================================================================
echo   KHOI DONG HE THONG QUAN LY VA DIEU HANH CONG VIEC CAP PHONG
echo ====================================================================
echo.

where node >nul 2>nul
if errorlevel 1 goto :NO_NODE

node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>nul
if errorlevel 1 goto :OLD_NODE

if exist "node_modules\express\package.json" goto :START_SERVER

echo [Lan chay dau tien] Dang tu dong cai dat thu vien may chu gon nhe...
echo Vui long doi khoang 10 - 15 giay (can co ket noi Internet o lan dau)...
call npm install --omit=dev --no-audit --no-fund
if errorlevel 1 goto :INSTALL_FAIL
echo.

:START_SERVER
echo Dang mo trinh duyet Web tai dia chi http://localhost:3001 ...
start /b cmd /c "timeout /t 2 /nobreak >nul && start http://localhost:3001"
node --no-warnings server/index.js
pause
exit /b 0

:NO_NODE
echo [HUONG DAN CAI DAT LAN DAU - CHI MAT 1 PHUT]
echo May tinh nay chua cai dat Node.js (moi truong chay ung dung).
echo.
echo Buoc 1: Truy cap trang chinh thuc https://nodejs.org
echo Buoc 2: Tai ban Node.js LTS (phien ban 22 tro len) va bam Next de cai.
echo Buoc 3: Sau khi cai xong, bam dup lai tep CHAY_UNG_DUNG_WINDOWS.bat nay!
echo.
set /p OPEN_WEB="Bam phim Enter de mo trang tai Node.js ngay bay gio..."
start https://nodejs.org
exit /b 1

:OLD_NODE
echo [THONG BAO CAP NHAT NODE.JS]
echo Phien ban Node.js tren may hien cu hon phien ban 22 (he thong can Node.js 22+ de dung co so du lieu SQLite tich hop san).
echo Vui long tai ban Node.js 22 LTS moi nhat tai https://nodejs.org va cai de cap nhat.
echo.
pause
start https://nodejs.org
exit /b 1

:INSTALL_FAIL
echo [LOI KET NOI MANG KHI CAI THU VIEN LAN DAU]
echo Khong tai duoc goi thu vien. Vui long kiem tra mang Internet va chay lai!
pause
exit /b 1
