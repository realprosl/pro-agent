// La huella (sha256) de los plugins instalados con /plugin install: se apunta al instalarlos, en ~/.pro-agent/huellas,
// y uno que haya cambiado después no se carga. Evita sorpresas (otro programa que lo pisa, una descarga a medias); quien
// pueda escribir en ~/.pro-agent también puede cambiar la huella: contra eso está la jaula de bash (plugins/sandbox.ts).
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { basename, dirname } from "estatic:path";
import { pluginsFolder } from "../paths";

function folder(): string { return dirname(pluginsFolder()) + "/huellas"; }
function nameOf(path: string): string { return basename(dirname(path)); }
function ours(path: string): boolean { return path.startsWith(pluginsFolder() + "/"); }

function hashOf(path: string): string {
  // En Linux sha256sum; en macOS, shasum.
  const done = spawnSync("/bin/sh", ["-c", "if command -v sha256sum >/dev/null 2>&1; then sha256sum < \"$1\"; else shasum -a 256 < \"$1\"; fi", "sh", path]);
  return done.status == 0 ? done.stdout.trim().split(" ")[0] : "";
}

/** Apunta la huella de un plugin instalado. */
export function saveFingerprint(path: string): boolean {
  const hash: string = hashOf(path);
  if (hash.length == 0) return false;
  mkdirSync(folder(), { recursive: true });
  const file: string = folder() + "/" + nameOf(path);
  // Aparte y de una vez: a medias, el plugin dejaría de cargar.
  return writeFileSync(file + ".nueva", hash + "\n").isOk() && renameSync(file + ".nueva", file).isOk();
}

export function forgetFingerprint(name: string): void { rmSync(folder() + "/" + name); }

/** Por qué no hay que cargar esa librería, o "". De los que no se instalaron con /plugin install no dice nada. */
export function fingerprintProblem(path: string): string {
  if (ours(path) == false || existsSync(path) == false) return "";
  const saved = readFileSync(folder() + "/" + nameOf(path));
  // Instalado antes de que hubiera huellas: vale lo que hay, y se apunta.
  if (saved.isOk() == false) { saveFingerprint(path); return ""; }
  const hash: string = hashOf(path);
  if (hash.length == 0) return "no se puede comprobar la huella de " + path;
  if (hash == saved.value().trim()) return "";
  return `${nameOf(path)} ha cambiado desde que se instaló. Si lo has cambiado tú, /plugin trust ${nameOf(path)}`;
}
