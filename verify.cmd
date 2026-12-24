@echo off
setlocal
cd /d "%~dp0"
call compile.cmd || exit /b 1
call run.cmd || exit /b 1
node service\test.mjs || exit /b 1
node service\http-test.mjs || exit /b 1
node service\network-test.mjs || exit /b 1
node service\replay.mjs || exit /b 1
