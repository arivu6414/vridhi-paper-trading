#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js 18+ is required. Install from https://nodejs.org/"
  exit 1
fi
echo "Starting Vridhi Paper Trading Platform at http://localhost:${PORT:-3000} ..."
exec node server/index.js
