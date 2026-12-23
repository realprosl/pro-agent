#!/usr/bin/env bash
# Compila los plugins (plugins/*.ts, solo código Estatic) a librerías dinámicas en build/.
# Cada plugin es una librería de Estatic: etsc build --shared.
# Uso: ./build.sh [--release] [plugin.ts ...]      (sin plugins, todos; --release, todos optimizados)
set -euo pipefail
all=; [ "${1:-}" != --release ] || { all=--release; shift; }
cd "$(cd "$(dirname "$0")" && pwd)"
case "$(uname -s)" in Darwin) ext=dylib ;; *) ext=so ;; esac
mkdir -p build
# Los que tienen panel usan el mismo easy-ui que el núcleo (lo descarga etsc install), con
# cualquiera de sus dos nombres.
easy="$(sed -n 's/.*"easy-ui": "\([^"]*\)".*/\1/p' estatic.config.json | head -1)"
whatsapp="$(sed -n 's/.*"whatsapp": "\([^"]*\)".*/\1/p' estatic.config.json | head -1)"
files=("$@"); [ ${#files[@]} -gt 0 ] || files=(plugins/*.ts)
for src in "${files[@]}"; do
  name="$(basename "${src%.ts}")"
  # Los que se redibujan con cada trozo de respuesta o con cada tecla, optimizados: tardan más en compilar.
  case "$name" in conversation|prompt|agents) speed=--release ;; *) speed=$all ;; esac
  etsc build "$src" --shared $speed --alias easy-ui "$easy" --alias easy-tui "$easy" --alias whatsapp "$whatsapp" --binary "build/lib$name.$ext" --no-progress >/dev/null
  echo "plugin: build/lib$name.$ext"
done
# El proceso que habla con WhatsApp va aparte, junto a pro-agent.
if [ $# -eq 0 ]; then
  etsc build bridge/main.ts --release --alias whatsapp "$whatsapp" --binary build/whatsapp-bridge --no-progress >/dev/null
  echo "programa: build/whatsapp-bridge"
fi
