#!/usr/bin/env bash
# Compila pro-agent y prepara Whisper, para dictar sin conexión. Se puede repetir: solo hace lo que falte de la voz.
# Uso: ./install.sh [--no-voice]      (--no-voice: sin Whisper, que descarga unos 550 MB)
set -euo pipefail
cd "$(cd "$(dirname "$0")" && pwd)"
voice=on
for arg in "$@"; do
  case "$arg" in --no-voice) voice=off ;; *) sed -n '2,3s/^# //p' "$0"; exit 2 ;; esac
done
command -v etsc >/dev/null || { echo "falta etsc: https://github.com/realprosl/estatic_ts"; exit 1; }
echo "- dependencias"; etsc install
echo "- plugins"; ./build.sh
echo "- pro-agent"; etsc build --release --no-progress
if [ "$voice" = on ]; then echo "- Whisper"; voice/preparar.sh; fi
echo "listo: $PWD/build/pro-agent"
