#!/usr/bin/env bash
# Prueba una carpeta de paquete/empaquetar.sh donde no hay etsc: que no falte ninguna librería del sistema, que
# cargue todo lo de tui.conf, desde cualquier carpeta y con un enlace, y que conteste a una petición.
# Necesita python3 y curl. Uso: paquete/probar.sh carpeta fake_stream_server.py
set -euo pipefail
pack="$(cd "$1" && pwd)"; fake="$(realpath "$2")"
work="$(mktemp -d)"; server=
trap '[ -z "$server" ] || kill "$server" 2>/dev/null || true; rm -rf "$work"' EXIT
export HOME="$work/home" DEEPSEEK_API_KEY=x
mkdir "$HOME" "$work/proyecto"
fail() { echo "FALLO $1" >&2; exit 1; }

missing="$(find "$pack/build" -type f ! -name LICENSE -exec ldd {} \; | grep 'not found' | sort -u || true)"
[ -z "$missing" ] || fail "faltan librerías: $missing"
echo "ok   librerías del sistema"

ln -s "$pack/build/pro-agent" "$work/pro-agent"
cd "$work/proyecto"
"$work/pro-agent" --plugins > "$work/plugins" || fail "no arranca: $(cat "$work/plugins")"
cat "$work/plugins"
wanted="$(grep -c '^plugin[[:space:]]' "$pack/tui.conf")"
[ "$(grep -c . "$work/plugins")" -ge "$wanted" ] || fail "tui.conf pide $wanted plugins y no están todos"
echo "ok   $wanted plugins"

if [ -d "$pack/build/whisper" ]; then
  "$pack/build/whisper/whisper-cli" --help >"$work/whisper" 2>&1 || fail "Whisper no arranca: $(cat "$work/whisper")"
  # Preparar el dictado es solo descargar el modelo.
  todo="$("$work/pro-agent" --worker "$pack/build/libvoice.so" worker:voice-install "")"
  [[ "$todo" == *"descargando el modelo"* && "$todo" != *cmake* ]] || fail "no encuentra su Whisper: $todo"
  echo "ok   Whisper"
fi

python3 -I "$fake" "$work/port" & server=$!
for _ in $(seq 50); do [ -s "$work/port" ] && break; sleep 0.1; done
export OPENAI_BASE_URL="http://127.0.0.1:$(cat "$work/port")" OPENAI_API_KEY=test-key OPENAI_MODEL=fake
answer="$(timeout 60 "$work/pro-agent" --no-session -p hola </dev/null 2>&1)" || fail "no contesta: $answer"
[ -n "$answer" ] || fail "contesta vacío"
echo "ok   contesta: $answer"
# TEMPORAL: el modelo de verdad.
cp -r "$pack" "$work/copia"; time "$work/copia/voice/preparar.sh"
curl -fsSL -o "$work/jfk.wav" https://github.com/ggml-org/whisper.cpp/raw/v1.9.6/samples/jfk.wav
time "$work/copia/build/whisper/whisper-cli" -m "$HOME/.pro-agent/voice/ggml-large-v3-turbo-q5_0.bin" -f "$work/jfk.wav" -l en --no-timestamps 2>"$work/w" | tee "$work/dicho"
grep -i "load_backend\|system_info" "$work/w" || true
grep -qi "country" "$work/dicho" || fail "no transcribe"
echo "ok   TRANSCRIBE"
