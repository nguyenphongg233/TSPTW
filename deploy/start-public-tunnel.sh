#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
COMPOSE_FILE="${SCRIPT_DIR}/docker-compose.tunnel.yml"
LOCAL_PORT="${LOCAL_PORT:-8080}"

if ! command -v docker >/dev/null 2>&1; then
  echo "Error: 'docker' CLI not found. Please install Docker Desktop first." >&2
  exit 1
fi

if ! docker info >/dev/null 2>&1; then
  echo "Error: Docker Desktop daemon is not running." >&2
  echo "Open Docker Desktop on your Mac, wait until the whale icon stops animating, then re-run:" >&2
  echo "  ./deploy/start-public-tunnel.sh" >&2
  exit 1
fi

echo "Building and starting TSPTW Studio + API + Caddy + Cloudflare Tunnel..."
(cd "${REPO_ROOT}" && docker compose -f "${COMPOSE_FILE}" up -d --build)

echo "Waiting for Cloudflare Quick Tunnel public HTTPS URL..."
TUNNEL_URL=""
for _ in $(seq 1 45); do
  TUNNEL_URL="$(
    (cd "${REPO_ROOT}" && docker compose -f "${COMPOSE_FILE}" logs tunnel 2>&1 || true) \
      | grep -Eo 'https://[a-z0-9.-]+\.trycloudflare\.com' \
      | tail -n 1 || true
  )"
  if [[ -n "${TUNNEL_URL}" ]]; then
    break
  fi
  sleep 1
done

echo ""
if [[ -n "${TUNNEL_URL}" ]]; then
  echo "============================================================"
  echo "Public HTTPS URL (share with anyone):"
  echo "  ${TUNNEL_URL}"
  echo "============================================================"
else
  echo "Tunnel container started, but the public URL did not appear within 45s."
  echo "Check logs manually with:"
  echo "  docker compose -f deploy/docker-compose.tunnel.yml logs -f tunnel"
fi

echo ""
echo "Local URL (this Mac only):"
echo "  http://localhost:${LOCAL_PORT}"
echo ""
echo "Useful commands:"
echo "  Keep Mac awake while sharing : caffeinate -dims"
echo "  Stop public stack            : docker compose -f deploy/docker-compose.tunnel.yml down"
