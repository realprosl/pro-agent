// Rutas confinadas en una carpeta raíz, para las herramientas de ficheros
// (no forma parte del protocolo de plugins). Vale para rutas que aún no existen.
import process from "estatic:process";
import { spawnSync } from "estatic:child_process";

export function realPath(path: string): string {
  const r = spawnSync("realpath", [path]);
  if (r.error !== undefined || r.status != 0) return "";
  return r.stdout.trim();
}

function isSymlink(path: string): boolean {
  return spawnSync("test", ["-L", path]).status == 0;
}

// Ruta real de `wanted` dentro de `root` (ya resuelta), o error si se sale.
export function resolveInside(root: string, wanted: string): Result<string, string> {
  if (wanted.length == 0) return err<string>("falta la ruta");
  const full: string = wanted.startsWith("/") ? wanted : root + "/" + wanted;
  const parts: string[] = full.split("/");
  // Se busca el tramo más largo que ya existe; el resto se añade tal cual.
  let used: number = parts.length;
  let real: string = "";
  while (used > 0) {
    let prefix: string = "";
    for (let i = 0; i < used; i++) {
      if (parts[i].length > 0) prefix = prefix + "/" + parts[i];
    }
    real = realPath(prefix.length == 0 ? "/" : prefix);
    if (real.length > 0) break;
    used = used - 1;
  }
  if (real.length == 0) return err<string>("ruta inexistente: " + wanted);
  let first: boolean = true;
  for (let i = used; i < parts.length; i++) {
    const part: string = parts[i];
    if (part.length == 0 || part == ".") continue;
    if (part == "..") return err<string>("ruta no permitida: " + wanted);
    real = real + "/" + part;
    // Un enlace roto apuntaría donde quiera: no se sigue.
    if (first && isSymlink(real)) return err<string>("ruta no permitida (enlace roto): " + wanted);
    first = false;
  }
  if (real != root && real.startsWith(root + "/") == false) return err<string>("ruta fuera de " + root + ": " + wanted);
  return ok(real);
}

/** Los plugins instalados con /plugin install, cada uno en su carpeta (plugin.so, src y origen). */
export function pluginsFolder(): string { return (process.env["HOME"] ?? "") + "/.pro-agent/plugins"; }

/** Donde el núcleo guarda enteras las salidas largas (tui/output.ts). */
export function outputsFolder(): string { return (process.env["HOME"] ?? "") + "/.pro-agent/outputs"; }

// Como resolveInside, pero deja leer también las salidas guardadas.
export function resolveReadable(root: string, wanted: string): Result<string, string> {
  const inside = resolveInside(root, wanted);
  if (inside.isOk() || wanted.startsWith("/") == false) return inside;
  const outputs: string = realPath(outputsFolder());
  if (outputs.length == 0) return inside;
  const saved = resolveInside(outputs, wanted);
  return saved.isOk() ? saved : inside;
}
