#!/usr/bin/env bash
# Primer arranque de Mapa de Red en Linux, macOS y Termux.
# Instala Node.js si falta, ejecuta npm install cuando hace falta y abre la app.
set -euo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$RAIZ"

MODO="dev"
PUERTO="3000"
SOLO_PREPARAR=0
ABRIR=0

uso() {
  cat <<'EOF'
Uso: ./start.sh [--prod] [--port 3000] [--solo-preparar] [--abrir]

  (sin opciones)     instala dependencias si faltan y ejecuta npm run dev
  --prod             arranca la versión de producción (npm run build && npm start)
  --port N           puerto HTTP (predeterminado 3000)
  --solo-preparar    instala Node y dependencias, pero no inicia el servidor
  --abrir            intenta abrir el navegador cuando el servidor arranca

La primera vez revisa node_modules. Si no existe, o si package-lock.json
es más reciente, ejecuta npm install.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --prod) MODO="prod" ;;
    --port)
      PUERTO="${2:-}"
      if [[ -z "$PUERTO" ]]; then
        echo "Falta el número de puerto después de --port." >&2
        exit 1
      fi
      shift
      ;;
    --solo-preparar) SOLO_PREPARAR=1 ;;
    --abrir) ABRIR=1 ;;
    -h|--help) uso; exit 0 ;;
    *)
      echo "Opción no reconocida: $1" >&2
      uso
      exit 1
      ;;
  esac
  shift
done

es_termux() {
  [[ -n "${PREFIX:-}" && "${PREFIX}" == *com.termux* ]] || [[ -d /data/data/com.termux/files/usr ]]
}

como_root() {
  if [[ "$(id -u)" -eq 0 ]]; then
    bash -c "$1"
  elif command -v sudo >/dev/null 2>&1; then
    echo "Se necesita privilegio de administrador para instalar paquetes."
    sudo bash -c "$1"
  else
    echo "No hay sudo en este equipo. Ejecute como root:" >&2
    echo "  $1" >&2
    return 1
  fi
}

instalar_node() {
  echo "Node.js o npm no están instalados. Se intentará instalarlos."
  if es_termux && command -v pkg >/dev/null 2>&1; then
    pkg update -y
    pkg install -y nodejs
    return
  fi
  if [[ "$(uname -s)" == "Darwin" ]]; then
    if command -v brew >/dev/null 2>&1; then
      brew install node
      return
    fi
    echo "En macOS instale Node.js LTS con Homebrew (brew install node) o desde https://nodejs.org" >&2
    return 1
  fi
  local gestor=""
  if command -v apt-get >/dev/null 2>&1; then gestor="apt"
  elif command -v dnf >/dev/null 2>&1; then gestor="dnf"
  elif command -v pacman >/dev/null 2>&1; then gestor="pacman"
  elif command -v apk >/dev/null 2>&1; then gestor="apk"
  elif command -v pkg >/dev/null 2>&1; then gestor="pkg"
  fi
  if [[ -z "$gestor" ]]; then
    echo "No se detectó apt, dnf, pacman, apk ni pkg." >&2
    echo "Instale Node.js LTS desde https://nodejs.org y vuelva a ejecutar ./start.sh" >&2
    return 1
  fi
  local comando=""
  case "$gestor" in
    apt) comando="apt-get update && apt-get install -y nodejs npm" ;;
    dnf) comando="dnf install -y nodejs npm" ;;
    pacman) comando="pacman -Sy --noconfirm nodejs npm" ;;
    apk) comando="apk add --no-cache nodejs npm" ;;
    pkg) comando="pkg install -y nodejs" ;;
  esac
  echo "Gestor detectado: $gestor"
  como_root "$comando"
}

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  instalar_node
fi

if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  echo "Node.js sigue sin estar disponible en el PATH. Abra una terminal nueva o instálelo desde https://nodejs.org" >&2
  exit 1
fi

echo "Node $(node -v) · npm $(npm -v)"

necesita_instalar=0
if [[ ! -d node_modules ]]; then
  echo "No existe node_modules. Primera ejecución: se instalarán las dependencias."
  necesita_instalar=1
elif [[ -f package-lock.json && package-lock.json -nt node_modules ]]; then
  echo "package-lock.json es más reciente que node_modules. Se actualizarán las dependencias."
  necesita_instalar=1
else
  echo "Dependencias al día (node_modules ya existe)."
fi

if [[ "$necesita_instalar" -eq 1 ]]; then
  npm install
fi

if [[ "$SOLO_PREPARAR" -eq 1 ]]; then
  echo "Preparación lista. No se inició el servidor (--solo-preparar)."
  exit 0
fi

if [[ "$ABRIR" -eq 1 ]]; then
  ( sleep 2
    url="http://localhost:${PUERTO}"
    if command -v xdg-open >/dev/null 2>&1; then xdg-open "$url" >/dev/null 2>&1 || true
    elif command -v open >/dev/null 2>&1; then open "$url" >/dev/null 2>&1 || true
    elif es_termux && command -v termux-open-url >/dev/null 2>&1; then termux-open-url "$url" || true
    else echo "Abra el navegador en $url"
    fi
  ) &
fi

if [[ -x "$RAIZ/actualizar.sh" || -f "$RAIZ/actualizar.sh" ]]; then
  chmod +x "$RAIZ/actualizar.sh" || true
  nohup "$RAIZ/actualizar.sh" --escuchar >/dev/null 2>&1 &
  echo "Actualizador en escucha del repositorio de GitHub."
fi

echo "Iniciando Mapa de Red en http://localhost:${PUERTO} (modo ${MODO})."
export PORT="$PUERTO"
if [[ "$MODO" == "prod" ]]; then
  npm run build
  exec npm run start -- --port "$PUERTO"
fi
exec npm run dev -- --port "$PUERTO"
