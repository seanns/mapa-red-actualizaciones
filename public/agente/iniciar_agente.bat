@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"

where py >nul 2>&1
if errorlevel 1 goto buscar_python3
py -3 -c "import sys; raise SystemExit(0 if sys.version_info[0] >= 3 else 1)" >nul 2>&1
if errorlevel 1 goto buscar_python3
set "PY=py -3"
goto herramientas

:buscar_python3
where python3 >nul 2>&1
if errorlevel 1 goto buscar_python
set "PY=python3"
goto herramientas

:buscar_python
where python >nul 2>&1
if errorlevel 1 goto instalar_python
python -c "import sys; raise SystemExit(0 if sys.version_info[0] >= 3 else 1)" >nul 2>&1
if errorlevel 1 goto instalar_python
set "PY=python"
goto herramientas

:instalar_python
echo Python no esta instalado.
where winget >nul 2>&1
if errorlevel 1 (
  echo winget no esta disponible.
  echo Instale Python 3 desde https://www.python.org/downloads/ y marque "Add python.exe to PATH".
  echo Despues ejecute de nuevo iniciar_agente.bat
  exit /b 1
)
echo Instalando Python 3 con winget...
winget install --id Python.Python.3.12 -e --accept-source-agreements --accept-package-agreements
if errorlevel 1 (
  echo winget no pudo instalar Python. Descarguelo desde https://www.python.org/downloads/
  exit /b 1
)
echo Cierre esta ventana, abras una nueva y ejecute iniciar_agente.bat
exit /b 0

:herramientas
echo Python:
%PY% --version
echo El agente solo usa la biblioteca estandar. No hace falta pip.
where ping >nul 2>&1 || echo Falta ping. En Windows suele venir con el sistema: donde ping
where tracert >nul 2>&1 || echo Falta tracert. Es parte de Windows; revise el PATH del sistema.
where arp >nul 2>&1 || echo Falta arp. Es parte de Windows; el agente tambien puede usar la tabla que devuelva el sistema.
echo Iniciando el agente en http://127.0.0.1:8765
%PY% "%~dp0agente_local.py" %*
exit /b %ERRORLEVEL%
