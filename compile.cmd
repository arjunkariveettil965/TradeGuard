@echo off
setlocal
cd /d "%~dp0"
if not defined VSCMD_VER call "%ProgramFiles%\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
if not exist build mkdir build
cl /nologo /EHsc /std:c++20 /W4 /WX /O2 gateway.cpp /Fo:build\gateway.obj /Fe:build\gateway.exe || exit /b 1
