#!/usr/bin/env bash
# Compila whisper.cpp para repartirlo: que funcione en cualquier Linux x86 de 64 bits, no solo donde se compila.
# Lleva el cálculo en varias versiones (sin AVX, con AVX2, con AVX-512…) y al arrancar elige la mejor para ese
# procesador. La versión de whisper.cpp es la de voice/setup.ts, que en build/whisper la encuentra sin instalar nada.
# Uso: voice/compilar-whisper.sh carpeta      (necesita git, cmake y un compilador de C++)
set -euo pipefail
[ $# -eq 1 ] || { echo "uso: voice/compilar-whisper.sh carpeta" >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
value() { sed -n "s/^const $1: string = \"\([^\"]*\)\";.*/\1/p" "$here/setup.ts"; }
version="$(value version)"; commit="$(value commit)"
[ -n "$version" ] && [ -n "$commit" ] || { echo "voice/setup.ts no dice la versión de whisper.cpp" >&2; exit 1; }
mkdir -p "$1"; out="$(cd "$1" && pwd)"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT

git -c advice.detachedHead=false clone -q --depth 1 -b "$version" https://github.com/ggml-org/whisper.cpp "$work/src"
[ "$(git -C "$work/src" rev-parse HEAD)" = "$commit" ] || { echo "whisper.cpp no es la versión esperada" >&2; exit 1; }
# Sin OpenMP: libgomp no está en todos los sistemas.
cmake -S "$work/src" -B "$work/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON -DGGML_BACKEND_DL=ON -DGGML_CPU_ALL_VARIANTS=ON \
  -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF -DWHISPER_BUILD_TESTS=OFF -DCMAKE_BUILD_WITH_INSTALL_RPATH=ON '-DCMAKE_INSTALL_RPATH=$ORIGIN' >"$work/log" 2>&1 \
  && cmake --build "$work/build" -j "$(nproc)" >>"$work/log" 2>&1 || { tail -n 30 "$work/log" >&2; exit 1; }

# El programa, las versiones del cálculo y las librerías con el nombre con el que se piden (sin enlaces).
mapfile -t made < <(find "$work/build" -type f \( -name whisper-cli -o -name 'lib*.so*' \))
for file in "${made[@]}"; do
  name="$(basename "$file")"
  case "$name" in lib*) as="$(objdump -p "$file" | sed -n 's/^ *SONAME *//p')"; name="${as:-$name}" ;; esac
  install -m 755 "$file" "$out/$name"
done
install -m 644 "$work/src/LICENSE" "$out/"

# Que transcriba de verdad, ya en su sitio y con el modelo mínimo que trae whisper.cpp para sus pruebas.
"$out/whisper-cli" -m "$work/src/models/for-tests-ggml-tiny.bin" -f "$work/src/samples/jfk.wav" >/dev/null 2>"$work/log" || { cat "$work/log" >&2; exit 1; }
ls -l "$out"
