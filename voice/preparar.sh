#!/usr/bin/env bash
# Deja Whisper listo para dictar: lo mismo que /voice install, que es quien sabe hacerlo. Si ya está, no hace nada.
# Lo usan install.sh y descargar.sh. Uso: voice/preparar.sh      (con pro-agent ya en build/)
set -euo pipefail
cd "$(cd "$(dirname "$0")/.." && pwd)"
[ -f build/libvoice.so ] || exit 0
script="$(build/pro-agent --config tui.conf --worker "$PWD/build/libvoice.so" worker:voice-install "" </dev/null)"
# Cuenta cómo va por el descriptor 3: en un terminal, siempre en la misma línea; si no, solo lo que cambia de tarea.
if [ -t 1 ]; then show() { while read -r at what; do printf '\r\033[K  %s%s' "$what" "$([ "$at" = - ] || echo " $at%")"; done; printf '\r\033[K'; }
else show() { sed -un 's/^- /  /p'; }; fi
# Sin Whisper lo demás funciona igual.
{ sh -c "$script" 3>&1 >&4 2>&4 </dev/null | show; } 4>&2 || echo "Whisper no se ha podido preparar. Lo demás está listo; para repetirlo, /voice install"
