#!/usr/bin/env bash
# Escucha el repositorio de GitHub y aplica actualizaciones automaticas.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$RAIZ"

ESTADO="$RAIZ/.instalacion"
VERSION_FILE="$ESTADO/version.txt"
LOG_FILE="$ESTADO/actualizaciones.log"
LOCK_FILE="$ESTADO/escucha.pid"
CONFIG="$RAIZ/actualizacion.json"
mkdir -p "$ESTADO"

log() {
  local linea
  linea="$(date '+%Y-%m-%d %H:%M:%S') $*"
  printf '%s\n' "$linea" | tee -a "$LOG_FILE"
}

leer_config() {
  if [[ ! -f "$CONFIG" ]]; then
    echo "Falta actualizacion.json." >&2
    exit 1
  fi
  REPO="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1], encoding="utf-8")).get("repositorio",""))' "$CONFIG")"
  RAMA="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1], encoding="utf-8")).get("rama","main"))' "$CONFIG")"
  INTERVALO="$(python3 -c 'import json,sys; print(int(json.load(open(sys.argv[1], encoding="utf-8")).get("intervaloSegundos",180)))' "$CONFIG")"
  if [[ ! "$REPO" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]; then
    echo "actualizacion.json no tiene un repositorio GitHub valido." >&2
    exit 1
  fi
  if [[ ! "$RAMA" =~ ^[A-Za-z0-9._/-]+$ ]]; then
    echo "actualizacion.json tiene una rama invalida." >&2
    exit 1
  fi
  if [[ "$INTERVALO" -lt 60 ]]; then INTERVALO=60; fi
}

remoto_sha() {
  local url="https://api.github.com/repos/${REPO}/commits/${RAMA}"
  local cuerpo
  cuerpo="$(curl -fsSL -H "User-Agent: MapaRedActualizador/1.0" -H "Accept: application/vnd.github+json" "$url")"
  SHA="$(printf '%s' "$cuerpo" | python3 -c 'import json,sys; print(json.load(sys.stdin)["sha"])')"
  if [[ ! "$SHA" =~ ^[0-9a-f]{40}$ ]]; then
    echo "GitHub no devolvio un commit valido." >&2
    exit 1
  fi
}

aplicar() {
  local tmp raiz lock_antes="" lock_despues=""
  tmp="$(mktemp -d)"
  curl -fsSL -o "$tmp/fuente.zip" "https://codeload.github.com/${REPO}/zip/${SHA}"
  mkdir -p "$tmp/extraido"
  python3 - "$tmp/fuente.zip" "$tmp/extraido" <<'PY'
import sys, zipfile
zip_path, destino = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(zip_path) as zf:
    for info in zf.infolist():
        nombre = info.filename.replace("\\", "/")
        if nombre.startswith("/") or ".." in nombre.split("/"):
            raise SystemExit("ZIP con ruta insegura")
    zf.extractall(destino)
PY
  raiz="$(find "$tmp/extraido" -mindepth 1 -maxdepth 1 -type d | head -n 1)"
  if [[ -z "$raiz" ]]; then
    echo "El ZIP de GitHub no trajo archivos." >&2
    rm -rf "$tmp"
    exit 1
  fi
  if [[ -f "$RAIZ/package-lock.json" ]]; then
    lock_antes="$(sha256sum "$RAIZ/package-lock.json" | awk '{print $1}')"
  fi
  shopt -s dotglob
  for item in "$raiz"/*; do
    nombre="$(basename "$item")"
    case "$nombre" in
      node_modules|.next|.git|.instalacion) continue ;;
    esac
    if [[ -d "$item" ]]; then
      mkdir -p "$RAIZ/$nombre"
      cp -a "$item"/. "$RAIZ/$nombre/"
    else
      cp -a "$item" "$RAIZ/$nombre"
    fi
    # cp -a origen/. destino/ fusiona el contenido y no crea destino/origen.
  done
  shopt -u dotglob
  if [[ -f "$RAIZ/package-lock.json" ]]; then
    lock_despues="$(sha256sum "$RAIZ/package-lock.json" | awk '{print $1}')"
  fi
  if [[ "$lock_antes" != "$lock_despues" ]] && command -v npm >/dev/null 2>&1; then
    log "package-lock.json cambio. Ejecutando npm install."
    npm install
  fi
  printf '%s\n' "$SHA" > "$VERSION_FILE"
  rm -rf "$tmp"
  log "Actualizacion aplicada: $SHA. Reinicie Mapa de Red para usar los archivos nuevos."
}

revisar() {
  leer_config
  remoto_sha
  local local_sha=""
  if [[ -f "$VERSION_FILE" ]]; then local_sha="$(tr -d '[:space:]' < "$VERSION_FILE")"; fi
  if [[ "$local_sha" == "$SHA" ]]; then
    log "Ya esta instalada la version $SHA."
    return
  fi
  log "Hay una version nueva: $SHA"
  aplicar
}

escuchar() {
  if [[ -f "$LOCK_FILE" ]]; then
    local viejo
    viejo="$(tr -d '[:space:]' < "$LOCK_FILE")"
    if [[ "$viejo" =~ ^[0-9]+$ ]] && kill -0 "$viejo" 2>/dev/null; then
      log "El actualizador ya esta escuchando."
      exit 0
    fi
  fi
  printf '%s\n' "$$" > "$LOCK_FILE"
  trap 'rm -f "$LOCK_FILE"' EXIT
  log "Escuchando actualizaciones."
  while true; do
    revisar || log "No se pudo revisar el repositorio."
    leer_config
    sleep "$INTERVALO"
  done
}

if [[ "${1:-}" == "--escuchar" ]]; then
  escuchar
else
  revisar
fi
