@echo off
setlocal
cd /d "%~dp0"
if /I "%~1"=="--escuchar" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0actualizar.ps1" -Escuchar
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0actualizar.ps1" -UnaVez
)
