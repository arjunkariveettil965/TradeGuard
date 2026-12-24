@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\ws\package.json (
  call npm ci --ignore-scripts --no-audit --no-fund || goto failed
)
call compile.cmd || goto failed
node service\server.mjs
if errorlevel 1 goto failed
exit /b
:failed
echo See the error above. Check Node.js 24 and Visual Studio 2022 C++ tools.
pause
exit /b 1
