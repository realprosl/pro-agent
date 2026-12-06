#!/usr/bin/env bash
# Compila los plugins de ejemplo a librerías dinámicas en examples/agent/build/.
# Uso: examples/agent/build.sh [CXX]     (por defecto g++)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cxx="${1:-${CXX:-g++}}"
abi="$here/lib/plugin/native"
case "$(uname -s)" in Darwin) ext=dylib ;; *) ext=so ;; esac
mkdir -p "$here/build"
for src in "$here"/plugins/*.cpp; do
  name="$(basename "${src%.cpp}")"
  "$cxx" -std=c++20 -O2 -fPIC -shared -Wall -Wextra -I"$abi" -I"$here/plugins" \
    "$src" -o "$here/build/lib$name.$ext"
  echo "plugin: build/lib$name.$ext"
done
