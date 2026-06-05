#!/usr/bin/env bash
# Start offline CAD viewer – tilgængelig på lokalt netværk
cd "$(dirname "$0")"
PORT="${1:-8080}"

LAN_IP=$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}')
LAN_IP="${LAN_IP:-$(hostname -I 2>/dev/null | awk '{print $1}')}"

echo "CAD Viewer starter på port ${PORT}"
echo ""
echo "  Lokalt:    http://localhost:${PORT}"
if [ -n "$LAN_IP" ]; then
  echo "  Netværk:   http://${LAN_IP}:${PORT}"
fi
echo ""
echo "Tryk Ctrl+C for at stoppe"
python3 -m http.server "$PORT" --bind 0.0.0.0
