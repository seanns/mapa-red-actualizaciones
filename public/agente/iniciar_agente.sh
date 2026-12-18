#!/usr/bin/env bash
# Primer arranque del agente local. Solo biblioteca estándar de Python.
# En Linux, macOS y Termux instala python3 y herramientas de red si faltan.
set -euo pipefail

DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$DIR"

es_termux() {
  [[ -n "${PREFIX:-}" && "${PREFIX}" == *com.termux* ]] || [[ -d /data/data/com.termux/files/usr ]]
}

como_root() {
  if [[ "$(id -u)" -eq 0 ]]; then
    bash -c "$1"
  elif command -v sudo >/dev/null 2>&1; then
    echo "Se necesita administrador para: $1"
    sudo bash -c "$1"
  else
    echo "No hay sudo. Ejecute como root: $1" >&2
    return 1
  fi
}

instalar_python() {
  echo "No se encontró python3."
  if es_termux && command -v pkg >/dev/null 2>&1; then
    pkg update -y
    pkg install -y python
    return
  fi
  if [[ "$(uname -s)" == "Darwin" ]] && command -v brew >/dev/null 2>&1; then
    brew install python
    return
  fi
  if command -v apt-get >/dev/null 2>&1; then como_root "apt-get update && apt-get install -y python3"; return; fi
  if command -v dnf >/dev/null 2>&1; then como_root "dnf install -y python3"; return; fi
  if command -v pacman >/dev/null 2>&1; then como_root "pacman -Sy --noconfirm python"; return; fi
  if command -v apk >/dev/null 2>&1; then como_root "apk add --no-cache python3"; return; fi
  echo "Instale Python 3 y vuelva a ejecutar este script." >&2
  echo "  Termux: pkg install python" >&2
  echo "  Debian/Ubuntu: sudo apt-get install -y python3" >&2
  return 1
}

instalar_herramienta() {
  local nombre="$1"
  local debian="$2"
  local termux="$3"
  if command -v "$nombre" >/dev/null 2>&1; then
    echo "Herramienta presente: $nombre"
    return 0
  fi
  echo "Falta $nombre. Se intentará instalarla."
  if es_termux && command -v pkg >/dev/null 2>&1; then
    pkg install -y $termux || echo "No se pudo instalar $nombre. En Termux: pkg install $termux"
    return 0
  fi
  if command -v apt-get >/dev/null 2>&1; then
    como_root "apt-get install -y $debian" || echo "Instálela a mano: sudo apt-get install -y $debian"
    return 0
  fi
  if command -v dnf >/dev/null 2>&1; then
    como_root "dnf install -y $debian" || echo "Instálela a mano: sudo dnf install -y $debian"
    return 0
  fi
  if [[ "$(uname -s)" == "Darwin" ]] && command -v brew >/dev/null 2>&1; then
    brew install "$nombre" || echo "En macOS, instale $nombre con Homebrew si el agente la necesita."
    return 0
  fi
  echo "No se pudo instalar $nombre automáticamente. El agente seguirá y omitirá esa sonda."
}

if ! command -v python3 >/dev/null 2>&1; then
  instalar_python
fi
if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 no está en el PATH." >&2
  exit 1
fi

echo "Python $(python3 --version 2>&1). El agente no necesita pip."
instalar_herramienta ping iputils-ping "inetutils"
instalar_herramienta traceroute traceroute traceroute || true
if ! command -v ip >/dev/null 2>&1; then
  instalar_herramienta ip iproute2 iproute2 || true
fi
if ! command -v arp >/dev/null 2>&1 && ! command -v ip >/dev/null 2>&1; then
  instalar_herramienta arp net-tools net-tools || true
fi

echo "Iniciando el agente en http://127.0.0.1:8765"
exec python3 "$DIR/agente_local.py" "$@"
