#!/usr/bin/env bash
# Compila los plugins (plugins/*.ts, solo código Estatic) a librerías dinámicas en build/.
# Cada plugin es una librería de Estatic: etsc build --shared.
# Uso: ./build.sh [--release] [plugin.ts ...]      (sin plugins, todos, bridge/main.ts, connect/main.ts y server/main.ts; --release, todos optimizados)
set -euo pipefail
all=; [ "${1:-}" != --release ] || { all=--release; shift; }
cd "$(cd "$(dirname "$0")" && pwd)"
case "$(uname -s)" in Darwin) ext=dylib ;; *) ext=so ;; esac
mkdir -p build
# Los que tienen panel usan el mismo easy-ui que el núcleo (lo descarga etsc install), con
# cualquiera de sus dos nombres.
easy="$(sed -n 's/.*"easy-ui": "\([^"]*\)".*/\1/p' estatic.config.json | head -1)"
whatsapp="$(sed -n 's/.*"whatsapp": "\([^"]*\)".*/\1/p' estatic.config.json | head -1)"
files=("$@"); [ ${#files[@]} -gt 0 ] || files=(plugins/*.ts bridge/main.ts connect/main.ts server/main.ts)
for src in "${files[@]}"; do
  # El proceso que habla con WhatsApp va aparte, junto a pro-agent.
  if [ "$src" = bridge/main.ts ]; then
    etsc build "$src" --release --alias whatsapp "$whatsapp" --binary build/whatsapp-bridge --no-progress >/dev/null
    echo "programa: build/whatsapp-bridge"
    continue
  fi
  # El que enseña en este terminal un pro-agent de otro equipo.
  if [ "$src" = connect/main.ts ]; then
    etsc build "$src" --release --alias easy-ui "$easy" --binary build/pro-agent-connect --no-progress >/dev/null
    echo "programa: build/pro-agent-connect"
    continue
  fi
  # El que reparte entre los proyectos de un servidor.
  if [ "$src" = server/main.ts ]; then
    etsc build "$src" --config estatic.config.json --release --binary build/pro-agent-server --no-progress >/dev/null
    echo "programa: build/pro-agent-server"
    continue
  fi
  name="$(basename "${src%.ts}")"
  # Los que se redibujan con cada trozo de respuesta o con cada tecla, optimizados: tardan más en compilar.
  # Lleva SQLite, que trae código en C: sus opciones están en la configuración del proyecto.
  if grep -q 'sqlite/sqlite' "$src"; then
    etsc build "$src" --config estatic.config.json --shared --release --binary "build/lib$name.$ext" --no-progress >/dev/null
    echo "plugin: build/lib$name.$ext"
    continue
  fi
  case "$name" in conversation|prompt|agents) speed=--release ;; *) speed=$all ;; esac
  etsc build "$src" --shared $speed --alias easy-ui "$easy" --alias easy-tui "$easy" --alias whatsapp "$whatsapp" --binary "build/lib$name.$ext" --no-progress >/dev/null
  echo "plugin: build/lib$name.$ext"
done
