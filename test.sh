#!/usr/bin/env bash
# Compila los plugins y el agente, comprueba los errores de configuración y lo
# maneja en un pseudoterminal contra un servidor falso de la API.
# Necesita etsc, g++, python3, node 22 y curl. Uso: ./test.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
failures=0
expect() { # descripción, texto esperado, salida real
  if [[ "$3" == *"$2"* ]]; then echo "ok   $1"; else echo "FALLO $1: esperaba «$2», salió «$3»"; failures=$((failures + 1)); fi
}

cd "$here"
etsc install >/dev/null
./build.sh >/dev/null
etsc build --release --no-progress >/dev/null

# 1. Errores de configuración (no necesitan terminal)
run() { env -u OPENAI_BASE_URL DEEPSEEK_API_KEY=x "$here/build/pro-agent" --config "$1" "${@:2}" </dev/null 2>&1 || true; }
printf 'plugin %s/build/libtool_read.so\n' "$here" > "$work/sin_llm.conf"
expect "falta el modelo" "ningún plugin ofrece un modelo" "$(run "$work/sin_llm.conf" -p hola)"
printf 'plugin %s/build/libtool_read.so\nplugin %s/build/libtool_read.so\n' "$here" "$here" > "$work/dos.conf"
expect "dos plugins con el mismo servicio" "lo ofrecen dos plugins" "$(run "$work/dos.conf")"
printf 'plugin /no/existe.so\n' > "$work/mal.conf"
expect "plugin inexistente" "dlopen" "$(run "$work/mal.conf")"
printf 'plugin %s/build/libtool_read.so\nnada x\n' "$here" > "$work/linea.conf"
expect "una línea que no es de ningún plugin" "orden desconocida" "$(run "$work/linea.conf" -p hola)"

# 2. La interfaz de terminal
for v in 1 2; do   # el mismo plugin en dos versiones, para recargarlo en marcha
  mkdir "$work/v$v"; sed "s/versión 1/versión $v/" tests/plugin_hola.ts > "$work/v$v/hola.ts"
  (cd "$work/v$v" && etsc build hola.ts --shared --binary "$work/hola$v.so" --no-progress >/dev/null)
done
etsc build tests/plugin_gancho.ts --shared --binary "$work/gancho.so" --no-progress >/dev/null
etsc build tests/plugin_completa.ts --shared --alias pro-agent "$here" --binary "$work/completa.so" --no-progress >/dev/null
etsc build tests/plugin_vista.ts --shared --alias pro-agent "$here" --binary "$work/vista.so" --no-progress >/dev/null
etsc build tests/plugin_modelo.ts --shared --alias pro-agent "$here" --binary "$work/modelo.so" --no-progress >/dev/null
etsc build tests/unit.ts --binary "$work/unit" --no-progress >/dev/null && "$work/unit" || failures=$((failures + 1))
deps="$here/.build/deps/whatsapp@main"
etsc build "$deps/tests/signal_peer.ts" --binary "$work/signal_peer" --no-progress >/dev/null
PLUGINS="$work" python3 -I "$here/tests/seguridad_test.py" || failures=$((failures + 1))
etsc build tests/unit_seguridad.ts --binary "$work/unit_seguridad" --no-progress >/dev/null && "$work/unit_seguridad" || failures=$((failures + 1))
python3 -I "$here/tests/crear_test.py" || failures=$((failures + 1))
WORLD="$deps/tests/world.mjs" BUILD="$work" node --test tests/whatsapp.test.mjs || failures=$((failures + 1))
etsc build tests/plugin_entrar.ts --shared --alias pro-agent "$here" --binary "$work/entrar.so" --no-progress >/dev/null
ENTRAR="$work/entrar.so" python3 -I "$here/tests/lejos_test.py" || failures=$((failures + 1))
HOLA="$work" python3 -I "$here/tests/tui_test.py" || failures=$((failures + 1))
python3 -I "$here/tests/historial_test.py" || failures=$((failures + 1))
python3 -I "$here/tests/api_test.py" || failures=$((failures + 1))
python3 -I "$here/tests/servidor_test.py" || failures=$((failures + 1))

[ "$failures" -eq 0 ] && echo "todo bien" || { echo "$failures fallo(s)"; exit 1; }
