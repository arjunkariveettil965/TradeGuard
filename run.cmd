@echo off
setlocal
cd /d "%~dp0"
if not defined VSCMD_VER call "%ProgramFiles%\Microsoft Visual Studio\2022\Community\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
if not exist build mkdir build
for %%i in (main tests benchmark) do (
 cl /nologo /EHsc /std:c++20 /W4 /WX /O2 %%i.cpp /Fo:build\%%i.obj /Fe:build\%%i.exe || exit /b 1
)
build\tests.exe || exit /b 1
build\main.exe || exit /b 1

build\main.exe orders.txt > build\first.txt || exit /b 1
build\main.exe orders.txt > build\second.txt || exit /b 1
fc /b build\first.txt build\second.txt || exit /b 1
build\benchmark.exe
