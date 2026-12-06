#!/usr/bin/env bash
# Prueba el agente: compila los plugins y el agente, y lo ejecuta con
# el modelo simulado y con el plugin de DeepSeek contra un servidor falso local.
# Necesita etsc, g++, python3 y curl. Uso: ./test.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"; server_pid=""
cleanup() { [ -n "$server_pid" ] && kill "$server_pid" 2>/dev/null || true; rm -rf "$work"; }
trap cleanup EXIT
failures=0
expect() { # descripción, texto esperado, salida real
  if [[ "$3" == *"$2"* ]]; then echo "ok   $1"; else echo "FALLO $1: esperaba «$2», salió «$3»"; failures=$((failures + 1)); fi
}

"$here/build.sh" >/dev/null
(cd "$here" && etsc build --config estatic.config.json --binary "$work/agent" >/dev/null)
cd "$here"

# 1. Modelo simulado + herramientas
cat > "$work/mock.conf" <<CONF
plugin $here/build/libllm_mock.so
plugin $here/build/libtool_time.so
plugin $here/build/libtool_files.so
plugin $here/build/libsession_log.so
option tool_root $here
option session_file $work/session.log
option max_steps 4
CONF
out="$("$work/agent" "$work/mock.conf" "¿qué hora es?")"; expect "herramienta time" "Resultado de la herramienta: 20" "$out"
out="$("$work/agent" "$work/mock.conf" "lee mock.conf")"; expect "herramienta read_file" "plugin build/libllm_mock.so" "$out"
out="$("$work/agent" "$work/mock.conf" "lee ../README.md")"; expect "read_file no sale de la raíz" "ruta no permitida" "$out"
out="$("$work/agent" "$work/mock.conf" "hola ñandú")"; expect "UTF-8 intacto" "eco: hola ñandú" "$out"
expect "sesión registrada" "[tool]" "$(cat "$work/session.log")"

# 2. Errores de configuración
printf 'plugin %s/build/libtool_time.so\n' "$here" > "$work/sin_llm.conf"
out="$("$work/agent" "$work/sin_llm.conf" x 2>&1 || true)"; expect "falta el servicio llm" "ningún plugin ofrece el servicio llm" "$out"
printf 'plugin %s/build/libllm_mock.so\nplugin %s/build/libllm_deepseek.so\noption llm_model m\n' "$here" "$here" > "$work/dos_llm.conf"
out="$("$work/agent" "$work/dos_llm.conf" x 2>&1 || true)"; expect "dos plugins con el mismo servicio" "lo ofrecen dos plugins" "$out"
printf 'plugin /no/existe.so\n' > "$work/mal.conf"
out="$("$work/agent" "$work/mal.conf" x 2>&1 || true)"; expect "plugin inexistente" "dlopen" "$out"

# 3. Plugin de DeepSeek contra un servidor falso
python3 "$here/tests/fake_llm_server.py" "$work/port" & server_pid=$!
for _ in $(seq 50); do [ -s "$work/port" ] && break; sleep 0.1; done
cat > "$work/ds.conf" <<CONF
plugin $here/build/libllm_deepseek.so
plugin $here/build/libtool_time.so
option llm_model fake-model
option llm_base_url http://127.0.0.1:$(cat "$work/port")
option max_steps 4
CONF
out="$(DEEPSEEK_API_KEY=test-key "$work/agent" "$work/ds.conf" "¿qué hora es?")"
expect "DeepSeek: llamada a herramienta y respuesta final" "— ¡listo! 😀 línea1" "$out"
expect "DeepSeek: comillas y saltos de línea" 'línea2 "citada"' "$out"
out="$(DEEPSEEK_API_KEY=test-key "$work/agent" "$work/ds.conf" "hola")"; expect "DeepSeek: texto directo" "hola desde el servidor falso" "$out"
out="$(DEEPSEEK_API_KEY=test-key "$work/agent" "$work/ds.conf" "falla" 2>&1 || true)"; expect "DeepSeek: error HTTP" "boom" "$out"
out="$(DEEPSEEK_API_KEY=otra "$work/agent" "$work/ds.conf" "hola" 2>&1 || true)"; expect "DeepSeek: clave incorrecta" "bad key" "$out"
out="$(env -u DEEPSEEK_API_KEY "$work/agent" "$work/ds.conf" "hola" 2>&1 || true)"; expect "DeepSeek: sin clave" "DEEPSEEK_API_KEY" "$out"

[ "$failures" -eq 0 ] && echo "todo bien" || { echo "$failures fallo(s)"; exit 1; }
