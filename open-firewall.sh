#!/usr/bin/env bash
# Åbn port 8080 i firewall for CAD Viewer på lokalt netværk
PORT="${1:-8080}"

if ! command -v ufw >/dev/null 2>&1; then
  echo "ufw ikke fundet. Prøv manuelt at åbne port ${PORT} i din firewall."
  exit 1
fi

echo "Åbner port ${PORT}/tcp i UFW (kun lokalt netværk anbefales)..."
sudo ufw allow "${PORT}/tcp" comment "CAD Viewer"

echo ""
sudo ufw status | grep -E "${PORT}|Status"
