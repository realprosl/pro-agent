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
if [ "$voice" = on ]; then
  echo "- Whisper"
  script="$(build/pro-agent --config tui.conf --worker "$PWD/build/libvoice.so" worker:voice-install "")"
  # Cuenta cómo va por el descriptor 3: en un terminal, siempre en la misma línea; si no, solo lo que cambia de tarea.
  if [ -t 1 ]; then show() { while read -r at what; do printf '\r\033[K  %s%s' "$what" "$([ "$at" = - ] || echo " $at%")"; done; printf '\r\033[K'; }
  else show() { sed -un 's/^- /  /p'; }; fi
  # Sin Whisper lo demás funciona igual.
  { sh -c "$script" 3>&1 >&4 2>&4 | show; } 4>&2 || { echo "Whisper no se ha podido preparar. Lo demás está listo; para repetirlo, /voice install"; exit 0; }
fi
echo "listo: $PWD/build/pro-agent"
