#!/usr/bin/env bash
# Deja el actualizador escuchando ahora y al iniciar la sesion, si el sistema lo permite.
set -euo pipefail
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
chmod +x "$RAIZ/actualizar.sh"
nohup "$RAIZ/actualizar.sh" --escuchar >/dev/null 2>&1 &

AUTOSTART="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
mkdir -p "$AUTOSTART"
cat > "$AUTOSTART/mapa-red-actualizaciones.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Mapa de Red actualizaciones
Exec=$RAIZ/actualizar.sh --escuchar
X-GNOME-Autostart-enabled=true
EOF

echo "El actualizador quedo escuchando."
echo "Arranque automatico: $AUTOSTART/mapa-red-actualizaciones.desktop"
