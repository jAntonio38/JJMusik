#!/bin/bash
# Compila el motor. Necesita: pip install ziglang
cd "$(dirname "$0")" && python3 -m ziglang cc -target wasm32-freestanding -mcpu=generic+simd128+bulk_memory -O3 -ffast-math -nostdlib \
  -Wl,--no-entry -Wl,--export-dynamic -Wl,-z,stack-size=65536 -Wl,--initial-memory=8388608 -Wl,--strip-all -o ../../static/ia/yamnet.wasm yamnet.c && ls -la ../../static/ia/yamnet.wasm
