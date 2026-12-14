#!/bin/sh
set -eu
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  for node_binary in "$HOME"/.local/share/fnm/node-versions/v*/installation/bin/node "$HOME"/.nvm/versions/node/v*/bin/node; do
    if [ -x "$node_binary" ]; then PATH=$(dirname "$node_binary"):$PATH; export PATH; fi
  done
fi
exec node tools/server.mjs
