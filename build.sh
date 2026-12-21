#!/usr/bin/env bash
# Compila los plugins (plugins/*.ts, solo código Estatic) a librerías dinámicas en build/.
# Cada plugin es una librería de Estatic: etsc build --shared.
# Uso: ./build.sh [plugin.ts ...]      (sin argumentos, todos)
set -euo pipefail
cd "$(cd "$(dirname "$0")" && pwd)"
case "$(uname -s)" in Darwin) ext=dylib ;; *) ext=so ;; esac
mkdir -p build
# Los que tienen panel usan el mismo easy-ui que el núcleo (lo descarga etsc install), con
# cualquiera de sus dos nombres.
easy="$(sed -n 's/.*"easy-ui": "\([^"]*\)".*/\1/p' estatic.config.json | head -1)"
files=("$@"); [ ${#files[@]} -gt 0 ] || files=(plugins/*.ts)
for src in "${files[@]}"; do
  name="$(basename "${src%.ts}")"
  etsc build "$src" --shared --alias easy-ui "$easy" --alias easy-tui "$easy" --binary "build/lib$name.$ext" --no-progress >/dev/null
  echo "plugin: build/lib$name.$ext"
done
