#!/usr/bin/env bash
# Compila los plugins (plugins/*.ts, solo código Estatic) a librerías dinámicas en build/.
# Cada plugin es una librería de Estatic: etsc build --shared.
# Uso: ./build.sh [plugin.ts ...]      (sin argumentos, todos)
set -euo pipefail
cd "$(cd "$(dirname "$0")" && pwd)"
case "$(uname -s)" in Darwin) ext=dylib ;; *) ext=so ;; esac
mkdir -p build
files=("$@"); [ ${#files[@]} -gt 0 ] || files=(plugins/*.ts)
for src in "${files[@]}"; do
  name="$(basename "${src%.ts}")"
  etsc build "$src" --shared --binary "build/lib$name.$ext" --no-progress >/dev/null
  echo "plugin: build/lib$name.$ext"
done
