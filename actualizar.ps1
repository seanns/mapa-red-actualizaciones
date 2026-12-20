# Escucha el repositorio de GitHub y aplica actualizaciones automaticas.
# No usa credenciales: el repositorio debe ser publico.
param(
  [switch]$Escuchar,
  [switch]$UnaVez
)

$ErrorActionPreference = "Stop"
Set-Location -Path $PSScriptRoot

$estadoDir = Join-Path $PSScriptRoot ".instalacion"
$versionFile = Join-Path $estadoDir "version.txt"
$logFile = Join-Path $estadoDir "actualizaciones.log"
$lockFile = Join-Path $estadoDir "escucha.pid"
$configFile = Join-Path $PSScriptRoot "actualizacion.json"

New-Item -ItemType Directory -Force -Path $estadoDir | Out-Null

function Write-Log([string]$Texto) {
  $linea = "{0} {1}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Texto
  Add-Content -Path $logFile -Value $linea -Encoding UTF8
  Write-Host $linea
}

function Read-Config {
  if (-not (Test-Path $configFile)) {
    throw "Falta actualizacion.json."
  }
  $cfg = Get-Content -Path $configFile -Raw -Encoding UTF8 | ConvertFrom-Json
  $repo = [string]$cfg.repositorio
  $rama = [string]$cfg.rama
  $intervalo = 180
  if ($cfg.intervaloSegundos) { $intervalo = [int]$cfg.intervaloSegundos }
  if ($repo -notmatch '^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$') {
    throw "actualizacion.json no tiene un repositorio GitHub valido."
  }
  if ($rama -notmatch '^[A-Za-z0-9._/-]+$') {
    throw "actualizacion.json tiene una rama invalida."
  }
  if ($intervalo -lt 60) { $intervalo = 60 }
  return @{ Repo = $repo; Rama = $rama; Intervalo = $intervalo }
}

function Get-Remoto($cfg) {
  $url = "https://api.github.com/repos/$($cfg.Repo)/commits/$($cfg.Rama)"
  $headers = @{
    "User-Agent" = "MapaRedActualizador/1.0"
    "Accept" = "application/vnd.github+json"
  }
  $etagFile = Join-Path $estadoDir "etag.txt"
  if (Test-Path $etagFile) {
    $headers["If-None-Match"] = (Get-Content -Path $etagFile -Raw).Trim()
  }
  try {
    $resp = Invoke-WebRequest -Uri $url -Headers $headers -UseBasicParsing -TimeoutSec 30
  } catch {
    $codigo = $_.Exception.Response.StatusCode.value__
    if ($codigo -eq 304) { return $null }
    throw
  }
  if ($resp.Headers["ETag"]) {
    Set-Content -Path $etagFile -Value ([string]$resp.Headers["ETag"]) -Encoding ASCII
  }
  $json = $resp.Content | ConvertFrom-Json
  $sha = [string]$json.sha
  if ($sha -notmatch '^[0-9a-f]{40}$') {
    throw "GitHub no devolvio un commit valido."
  }
  return $sha
}

function Test-RutaSegura([string]$Destino, [string]$Raiz) {
  $full = [System.IO.Path]::GetFullPath($Destino)
  $root = [System.IO.Path]::GetFullPath($Raiz)
  return $full.StartsWith($root, [System.StringComparison]::OrdinalIgnoreCase)
}

function Copy-Actualizacion([string]$Origen, [string]$Destino) {
  if (-not (Test-RutaSegura $Destino $PSScriptRoot)) {
    throw "Ruta de actualizacion rechazada: $Destino"
  }
  if (Test-Path $Origen -PathType Container) {
    if (-not (Test-Path $Destino)) { New-Item -ItemType Directory -Force -Path $Destino | Out-Null }
    Get-ChildItem -Path $Origen -Force | ForEach-Object {
      Copy-Actualizacion $_.FullName (Join-Path $Destino $_.Name)
    }
    return
  }
  $padre = Split-Path -Parent $Destino
  if ($padre -and -not (Test-Path $padre)) { New-Item -ItemType Directory -Force -Path $padre | Out-Null }
  Copy-Item -Path $Origen -Destination $Destino -Force
}

function Install-Actualizacion($cfg, [string]$Sha) {
  $tmp = Join-Path $env:TEMP ("mapa-red-update-" + [guid]::NewGuid().ToString("N"))
  New-Item -ItemType Directory -Force -Path $tmp | Out-Null
  try {
    $zip = Join-Path $tmp "fuente.zip"
    $url = "https://codeload.github.com/$($cfg.Repo)/zip/$Sha"
    Write-Log "Descargando $url"
    Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing -TimeoutSec 120
    $extract = Join-Path $tmp "extraido"
    Expand-Archive -Path $zip -DestinationPath $extract -Force
    $raizNueva = Get-ChildItem -Path $extract -Directory | Select-Object -First 1
    if (-not $raizNueva) { throw "El ZIP de GitHub no trajo archivos." }

    $lockAntes = ""
    $lockPath = Join-Path $PSScriptRoot "package-lock.json"
    if (Test-Path $lockPath) { $lockAntes = (Get-FileHash -Path $lockPath -Algorithm SHA256).Hash }

    $omitir = @("node_modules", ".next", ".git", ".instalacion")
    Get-ChildItem -Path $raizNueva.FullName -Force | ForEach-Object {
      if ($omitir -contains $_.Name) { return }
      $destino = Join-Path $PSScriptRoot $_.Name
      if (-not (Test-RutaSegura $destino $PSScriptRoot)) {
        throw "Ruta de actualizacion rechazada: $($_.Name)"
      }
      Copy-Actualizacion $_.FullName $destino
    }

    $lockDespues = ""
    if (Test-Path $lockPath) { $lockDespues = (Get-FileHash -Path $lockPath -Algorithm SHA256).Hash }
    if ($lockAntes -ne $lockDespues -and (Get-Command npm -ErrorAction SilentlyContinue)) {
      Write-Log "package-lock.json cambio. Ejecutando npm install."
      npm install
    }

    Set-Content -Path $versionFile -Value $Sha -Encoding ASCII
    Write-Log "Actualizacion aplicada: $Sha. Reinicie Mapa de Red para usar los archivos nuevos."
  } finally {
    Remove-Item -Path $tmp -Recurse -Force -ErrorAction SilentlyContinue
  }
}

function Invoke-Revision {
  $cfg = Read-Config
  $sha = Get-Remoto $cfg
  if (-not $sha) {
    Write-Log "Sin cambios en $($cfg.Repo) ($($cfg.Rama))."
    return
  }
  $local = ""
  if (Test-Path $versionFile) { $local = (Get-Content -Path $versionFile -Raw).Trim() }
  if ($local -eq $sha) {
    Write-Log "Ya esta instalada la version $sha."
    return
  }
  Write-Log "Hay una version nueva: $sha"
  Install-Actualizacion $cfg $sha
}

function Test-EscuchaActiva {
  if (-not (Test-Path $lockFile)) { return $false }
  $pidTexto = (Get-Content -Path $lockFile -Raw).Trim()
  if ($pidTexto -notmatch '^\d+$') { return $false }
  $proc = Get-Process -Id ([int]$pidTexto) -ErrorAction SilentlyContinue
  return [bool]$proc
}

if ($Escuchar) {
  if (Test-EscuchaActiva) {
    Write-Log "El actualizador ya esta escuchando."
    exit 0
  }
  Set-Content -Path $lockFile -Value $PID -Encoding ASCII
  try {
    Write-Log "Escuchando actualizaciones."
    while ($true) {
      try { Invoke-Revision } catch { Write-Log ("No se pudo revisar: " + $_.Exception.Message) }
      $cfg = Read-Config
      Start-Sleep -Seconds $cfg.Intervalo
    }
  } finally {
    if ((Test-Path $lockFile) -and ((Get-Content -Path $lockFile -Raw).Trim() -eq "$PID")) {
      Remove-Item -Path $lockFile -Force -ErrorAction SilentlyContinue
    }
  }
} else {
  Invoke-Revision
}
