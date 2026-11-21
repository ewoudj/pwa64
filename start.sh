#!/bin/sh
# Dev server via Vite (host UI is TypeScript under src/).
cd "$(dirname "$0")"
if [ ! -d node_modules ]; then
  npm install
fi
exec npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
