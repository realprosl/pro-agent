#!/usr/bin/env bash
# Deja en una carpeta lo ya compilado, con la misma estructura que el repositorio: build/, tui.conf y las
# fuentes (las usa /plugin install). La lista de plugins no está escrita en ningún sitio: es lo que haya en
# plugins/*.ts (build.sh), y se comprueba que esté también todo lo que carga tui.conf.
# Uso: paquete/empaquetar.sh carpeta      (antes: etsc install, ./build.sh, etsc build --release y
#      voice/compilar-whisper.sh build/whisper)
set -euo pipefail
[ $# -eq 1 ] || { echo "uso: paquete/empaquetar.sh carpeta" >&2; exit 2; }
root="$(cd "$(dirname "$0")/.." && pwd)"
[ ! -e "$1" ] || [ -z "$(ls -A "$1")" ] || { echo "la carpeta no está vacía: $1" >&2; exit 1; }
mkdir -p "$1"
out="$(cd "$1" && pwd)"
cd "$root"

# Las fuentes, sin las pruebas ni lo de GitHub.
git ls-files -z -- . ':!tests' ':!test.sh' ':!.github' | tar -c --null -T - | tar -x -C "$out"
mkdir -p "$out/.build" "$out/build"
tar -c --exclude=.git .build/deps | tar -x -C "$out"

# Lo compilado: los plugins de ahora, no los que quedaran de antes en build/.
libs=()
for src in plugins/*.ts; do libs+=("build/lib$(basename "${src%.ts}").so"); done
programs=(build/pro-agent build/whatsapp-bridge build/pro-agent-connect build/pro-agent-server)
for file in "${libs[@]}" "${programs[@]}"; do
  [ -f "$file" ] || { echo "falta $file: no se ha compilado" >&2; exit 1; }
  install -m 755 "$file" "$out/$file"
  strip --strip-unneeded "$out/$file"
done
while read -r file; do
  [ -f "$out/$file" ] || { echo "tui.conf carga $file, pero no hay ningún plugin que lo genere" >&2; exit 1; }
done < <(sed -n 's/^plugin[[:space:]]\{1,\}//p' tui.conf)

# Whisper, para dictar sin compilar nada (voice/compilar-whisper.sh).
whisper=()
if [ -f voice/compilar-whisper.sh ]; then
  [ -f build/whisper/whisper-cli ] || { echo "falta build/whisper: voice/compilar-whisper.sh build/whisper" >&2; exit 1; }
  cp -r build/whisper "$out/build/"
  whisper=(build/whisper/whisper-cli build/whisper/*.so*)
  chmod 755 "${whisper[@]/#/$out/}"
  strip --strip-unneeded "${whisper[@]/#/$out/}"
fi

# La versión de glibc que hace falta como poco.
glibc="$(cd "$out" && objdump -T "${libs[@]}" "${programs[@]}" "${whisper[@]}" | grep -o 'GLIBC_[0-9.]*' | sort -Vu | tail -1)"
printf 'fuente %s\nglibc %s\nplugins %s\n' "$(git rev-parse HEAD)" "${glibc#GLIBC_}" "${#libs[@]}" > "$out/PAQUETE"
cat "$out/PAQUETE"
du -sh "$out"
