# Primer arranque de Mapa de Red en Windows.
# Instala Node.js LTS con winget si falta, ejecuta npm install y abre la app.
param(
  [switch]$Prod,
  [int]$Port = 3000,
  [switch]$SoloPreparar,
  [switch]$Abrir
)

$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

function Write-Paso([string]$Texto) {
  Write-Host $Texto
}

if (-not (Get-Command node -ErrorAction SilentlyContinue) -or -not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Write-Paso "Node.js o npm no están instalados."
  if (Get-Command winget -ErrorAction SilentlyContinue) {
    Write-Paso "Instalando Node.js LTS con winget (OpenJS.NodeJS.LTS)..."
    winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
    $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
  } else {
    Write-Host "winget no está disponible." -ForegroundColor Yellow
    Write-Host "Instale Node.js LTS desde https://nodejs.org y vuelva a ejecutar .\start.ps1"
    exit 1
  }
}

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Host "Node.js sigue sin verse en esta ventana. Cierre PowerShell, ábralo de nuevo y ejecute .\start.ps1" -ForegroundColor Yellow
  exit 1
}

Write-Paso ("Node " + (node -v) + " · npm " + (npm -v))

$instalar = $false
if (-not (Test-Path "node_modules")) {
  Write-Paso "No existe node_modules. Primera ejecución: se instalarán las dependencias."
  $instalar = $true
} elseif ((Test-Path "package-lock.json") -and ((Get-Item "package-lock.json").LastWriteTime -gt (Get-Item "node_modules").LastWriteTime)) {
  Write-Paso "package-lock.json es más reciente que node_modules. Se actualizarán las dependencias."
  $instalar = $true
} else {
  Write-Paso "Dependencias al día (node_modules ya existe)."
}

if ($instalar) {
  npm install
}

if ($SoloPreparar) {
  Write-Paso "Preparación lista. No se inició el servidor (-SoloPreparar)."
  exit 0
}

$actualizador = Join-Path $PSScriptRoot "actualizar.ps1"
if (Test-Path $actualizador) {
  Start-Process -FilePath "powershell.exe" -ArgumentList "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$actualizador`" -Escuchar" -WorkingDirectory $PSScriptRoot -WindowStyle Hidden
  Write-Paso "Actualizador en escucha del repositorio de GitHub."
}

if ($Abrir) {
  Start-Process "http://localhost:$Port"
}

Write-Paso "Iniciando Mapa de Red en http://localhost:$Port"
$env:PORT = "$Port"
if ($Prod) {
  npm run build
  npm run start -- --port $Port --hostname 127.0.0.1
} else {
  npm run dev -- --port $Port --hostname 127.0.0.1
}
