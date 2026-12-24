#!/usr/bin/env bash
# Descarga pro-agent ya compilado para Linux x86 de 64 bits, listo para usar. Solo necesita git (y curl, para el modelo de voz): se compila en
# GitHub, en el momento de pedirlo, y si lo último ya estaba compilado se descarga sin esperar.
#
#   curl -fsSL https://raw.githubusercontent.com/realprosl/pro-agent/main/descargar.sh | bash
#   ./descargar.sh [carpeta] [--rama nombre] [--publicado] [--no-voice]
#
#   carpeta          dónde dejarlo (./pro-agent; dentro de una ya descargada, ella misma)
#   --rama nombre    otra rama en vez de main, para probarla
#   --publicado      lo último que haya compilado, sin pedir nada
#   --no-voice       sin el modelo de Whisper para dictar, que ocupa 547 MB (solo se descarga la primera vez)
#
# Pedir la compilación es subir la rama «compilar», así que git debe poder escribir en el repositorio (por
# https o por ssh). Si no puede, se pide con un botón en la web. PRO_AGENT_REPO cambia el repositorio.
set -euo pipefail

say() { printf '%s\n' "$*" >&2; }
fail() { say "$*"; exit 1; }

# De qué commit es lo publicado, sin descargarlo; "" si no hay nada.
published() {
  git -C "$tmp/git" fetch --quiet --depth 1 --filter=blob:none origin "+refs/heads/$ready:refs/heads/publicado" 2>/dev/null || return 0
  git -C "$tmp/git" log -1 --format=%B publicado | sed -n 's/^Fuente: //p'
}
exists() { [ -n "$(git ls-remote "$repo" "refs/heads/$1")" ]; }

main() {
  local folder="" branch=main latest=0 voice=1 repo path tmp ready request wanted here pushed=0 url started
  while [ $# -gt 0 ]; do
    case "$1" in
      --rama) [ $# -ge 2 ] || fail "falta el nombre de la rama"; branch="$2"; shift 2 ;;
      --publicado) latest=1; shift ;;
      --no-voice) voice=0; shift ;;
      -*) fail "uso: descargar.sh [carpeta] [--rama nombre] [--publicado] [--no-voice]" ;;
      *) folder="$1"; shift ;;
    esac
  done
  [ "$(uname -sm)" = "Linux x86_64" ] || fail "solo hay compilado para Linux x86 de 64 bits; esto es $(uname -sm)"
  command -v git >/dev/null || fail "hace falta git"
  export GIT_TERMINAL_PROMPT=0
  repo="${PRO_AGENT_REPO:-https://github.com/realprosl/pro-agent}"
  path="${repo#https://github.com/}"; path="${path#git@github.com:}"; path="${path%.git}"
  if [ -z "$folder" ]; then
    folder=pro-agent
    # Dentro de una carpeta ya descargada, se actualiza ella.
    if [ -n "${BASH_SOURCE[0]:-}" ]; then
      here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
      [ ! -f "$here/PAQUETE" ] || folder="$here"
    fi
  fi
  if [ -e "$folder" ] && [ ! -f "$folder/PAQUETE" ] && [ -n "$(ls -A "$folder")" ]; then
    fail "$folder ya existe y no es una descarga de estas; di otra carpeta"
  fi
  ready=linux-x64; request=compilar
  [ "$branch" = main ] || { ready="linux-x64-$branch"; request="compilar-$branch"; }

  tmp="$(mktemp -d)"
  # shellcheck disable=SC2064
  trap "rm -rf '$tmp'" EXIT
  git init --quiet --bare "$tmp/git"
  git -C "$tmp/git" remote add origin "$repo"

  if [ "$latest" -eq 0 ]; then
    wanted="$(git ls-remote "$repo" "refs/heads/$branch" | cut -f1)"
    [ -n "$wanted" ] || fail "no se encuentra la rama $branch en $repo"
    if [ "$(published)" != "$wanted" ]; then
      git -C "$tmp/git" fetch --quiet --depth 1 --filter=blob:none origin "$wanted"
      for url in "$repo" "git@github.com:$path.git"; do
        if GIT_SSH_COMMAND="${GIT_SSH_COMMAND:-ssh -oBatchMode=yes}" git -C "$tmp/git" push --quiet --force "$url" "$wanted:refs/heads/$request" 2>"$tmp/error"; then pushed=1; break; fi
      done
      if [ "$pushed" -eq 1 ]; then
        say "Compilando ${wanted:0:7} ($branch) en GitHub. Se puede seguir en https://github.com/$path/actions"
      else
        say "git no puede escribir en $path desde aquí, así que pídelo tú: «Run workflow», rama $branch, en"
        say "  https://github.com/$path/actions/workflows/paquete-linux.yml"
        say "Espero aquí. Para no esperar, ctrl+c y repite con --publicado."
      fi
      started=$SECONDS
      while :; do
        sleep 15
        # Al terminar, bien o mal, la action borra la rama con la que se pidió.
        if [ "$pushed" -eq 1 ] && ! exists "$request"; then
          [ "$(published)" = "$wanted" ] || fail "no ha compilado (o se ha pedido otra versión a la vez): https://github.com/$path/actions. Con --publicado se descarga la última que haya."
          break
        fi
        [ "$(published)" != "$wanted" ] || break
        [ $((SECONDS - started)) -lt 5400 ] || fail "ha pasado hora y media y no está: https://github.com/$path/actions"
        [ ! -t 2 ] || printf '\r%d min' $(((SECONDS - started) / 60)) >&2
      done
      [ ! -t 2 ] || printf '\r' >&2
    fi
  fi

  say "Descargando"
  if [ ! -d "$folder/.git" ]; then
    git clone --quiet --depth 1 --single-branch --branch "$ready" "$repo" "$folder" || fail "no hay nada compilado de $branch"
  else
    git -C "$folder" fetch --quiet --depth 1 "$repo" "refs/heads/$ready" || fail "no hay nada compilado de $branch"
    # tui.conf trae la lista de plugins de cada versión: tus cambios se ponen sobre el nuevo. Si chocan, manda
    # el nuevo y el tuyo queda al lado.
    git -C "$folder" show HEAD:tui.conf > "$tmp/base"
    git -C "$folder" show FETCH_HEAD:tui.conf > "$tmp/nuevo"
    if [ -f "$folder/tui.conf" ]; then cp "$folder/tui.conf" "$tmp/tuyo"; else cp "$tmp/base" "$tmp/tuyo"; fi
    git -C "$folder" reset --quiet --hard FETCH_HEAD
    if ! cmp -s "$tmp/base" "$tmp/tuyo"; then
      if git merge-file -p "$tmp/tuyo" "$tmp/base" "$tmp/nuevo" > "$tmp/junto"; then
        cat "$tmp/junto" > "$folder/tui.conf"
        say "Tus cambios en tui.conf siguen puestos"
      else
        cp "$tmp/tuyo" "$folder/tui.conf.antes"
        say "Tus cambios en tui.conf chocan con los nuevos: lo tuyo está en $folder/tui.conf.antes"
      fi
    fi
  fi
  folder="$(cd "$folder" && pwd)"
  # Whisper ya viene compilado; falta su modelo.
  if [ "$voice" -eq 1 ] && [ -f "$folder/voice/preparar.sh" ]; then
    say "Preparando el dictado"
    "$folder/voice/preparar.sh" >&2 || say "No se ha podido; lo demás está listo. Para repetirlo, /voice install"
  fi
  say "Listo ($(sed -n 's/^fuente \(.\{7\}\).*/\1/p' "$folder/PAQUETE")): $folder/build/pro-agent"
}
main "$@"
