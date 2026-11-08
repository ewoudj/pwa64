#!/usr/bin/env bash
# Build floooh/chips C64 → WASM (+ ES module glue) into web/public/
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
source "${EMSDK:-$HOME/emsdk}/emsdk_env.sh" >/dev/null 2>&1 || true

OUT_DIR="$ROOT/web/public"
mkdir -p "$OUT_DIR"

emcc "$ROOT/native/c64_wasm.c" \
  -I"$ROOT/vendor/chips" \
  -O2 \
  -sWASM=1 \
  -sMODULARIZE=1 \
  -sEXPORT_ES6=1 \
  -sEXPORT_NAME=createC64Module \
  -sALLOW_MEMORY_GROWTH=1 \
  -sENVIRONMENT=web \
  -sEXPORTED_RUNTIME_METHODS='["HEAPU8","HEAPF32","HEAPU32"]' \
  -sEXPORTED_FUNCTIONS='["_malloc","_free"]' \
  -o "$OUT_DIR/c64.js"

echo "Wrote $OUT_DIR/c64.js and $OUT_DIR/c64.wasm"
ls -la "$OUT_DIR"/c64.*
