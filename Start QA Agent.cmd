@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
set "arch=x64"
if /i "%PROCESSOR_ARCHITECTURE%"=="ARM64" set "arch=arm64"
set "version=v24.24.0"
set "bundle=node-%version%-win-%arch%"
set "cache=%LOCALAPPDATA%\QA Agent\runtime"
set "hash=97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"
if "%arch%"=="arm64" set "hash=e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f"
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" >nul 2>&1
if not errorlevel 1 goto ready
if exist "%cache%\%bundle%\node.exe" goto cached
echo Preparing a verified, private copy of Node.js for QA Agent...
if not exist "%cache%" mkdir "%cache%" || goto problem
set "stage=%cache%\setup-%RANDOM%-%RANDOM%"
mkdir "%stage%" || goto problem
curl.exe --fail --silent --show-error --proto "=https" --max-time 240 -o "%stage%\node.zip" "https://nodejs.org/dist/%version%/%bundle%.zip" || goto problem
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $sha=[Security.Cryptography.SHA256]::Create(); $file=[IO.File]::OpenRead([IO.Path]::Combine($env:stage,'node.zip')); try { $actual=[BitConverter]::ToString($sha.ComputeHash($file)).Replace('-','') } finally { $file.Dispose(); $sha.Dispose() }; if ($actual -ne $env:hash) {exit 1}" || goto problem
tar.exe -xf "%stage%\node.zip" -C "%stage%" || goto problem
move "%stage%\%bundle%" "%cache%\" >nul || goto problem
del "%stage%\node.zip"
rmdir "%stage%"
:cached
set "PATH=%cache%\%bundle%;%PATH%"
:ready
if "%~1"=="--prepare" (
  node -p "process.execPath"
  exit /b
)
if "%~1"=="--smoke" (
  node scripts\desktop.mjs --smoke
  exit /b
)
node scripts\desktop.mjs
if not errorlevel 1 exit /b 0
:problem
echo QA Agent could not start. Check network access and folder permissions.
echo Ask your assistant to verify the Node.js setup. Do not bypass a failed checksum.
if "%~1"=="" pause
exit /b 1
