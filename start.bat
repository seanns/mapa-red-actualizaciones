@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"

set "MODO=dev"
set "PUERTO=3000"
set "SOLO=0"
set "ABRIR=0"

:parse
if "%~1"=="" goto despues
if /I "%~1"=="--prod" set "MODO=prod" & shift & goto parse
if /I "%~1"=="--port" set "PUERTO=%~2" & shift & shift & goto parse
if /I "%~1"=="--solo-preparar" set "SOLO=1" & shift & goto parse
if /I "%~1"=="--abrir" set "ABRIR=1" & shift & goto parse
if /I "%~1"=="--help" goto ayuda
echo Opcion no reconocida: %~1
goto ayuda

:ayuda
echo Uso: start.bat [--prod] [--port 3000] [--solo-preparar] [--abrir]
echo Instala Node.js con winget si falta, ejecuta npm install la primera vez y abre la app.
exit /b 0

:despues
where node >nul 2>&1
if errorlevel 1 goto instalar_node
where npm >nul 2>&1
if errorlevel 1 goto instalar_node
goto node_ok

:instalar_node
echo Node.js o npm no estan instalados.
where winget >nul 2>&1
if errorlevel 1 (
  echo winget no esta disponible.
  echo Instale Node.js LTS desde https://nodejs.org y vuelva a ejecutar start.bat
  exit /b 1
)
echo Instalando Node.js LTS con winget ^(OpenJS.NodeJS.LTS^)...
winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
if errorlevel 1 (
  echo winget no pudo instalar Node.js. Instale Node.js LTS desde https://nodejs.org
  exit /b 1
)
echo Cierre esta ventana, abras una nueva y ejecute start.bat para que el PATH reconozca Node.js.
exit /b 0

:node_ok
echo Node:
node -v
echo npm:
call npm -v

if not exist "node_modules" (
  echo No existe node_modules. Primera ejecucion: se instalaran las dependencias.
  call npm install
  if errorlevel 1 exit /b 1
) else (
  echo Dependencias al dia ^(node_modules ya existe^).
)

if "%SOLO%"=="1" (
  echo Preparacion lista. No se inicio el servidor.
  exit /b 0
)

if exist "%~dp0actualizar.ps1" (
  start "" /min powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0actualizar.ps1" -Escuchar
  echo Actualizador en escucha del repositorio de GitHub.
)

if "%ABRIR%"=="1" start "" "http://localhost:%PUERTO%"

echo Iniciando Mapa de Red en http://localhost:%PUERTO% ^(modo %MODO%^).
if /I "%MODO%"=="prod" (
  call npm run build
  if errorlevel 1 exit /b 1
  call npm run start -- --port %PUERTO% --hostname 127.0.0.1
) else (
  call npm run dev -- --port %PUERTO% --hostname 127.0.0.1
)
exit /b %ERRORLEVEL%
