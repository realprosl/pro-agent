// Plugins "tool:read_file" y "tool:list_dir": leen dentro de una carpeta raíz
// (opción tool_root, por defecto "."). La ruta se resuelve con `realpath` y se
// rechaza lo que salga de la raíz (.., enlaces simbólicos, rutas absolutas).
import { readFileSync, readdirSync, statSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { definePlugin, onConfigure } from "estatic:plugin";
import { option } from "../common";

let root: string = ".";
const maxRead: number = 65536;
const maxFile: number = 1048576;

function realPath(path: string): string {
  const r = spawnSync("realpath", [path]);
  if (r.error !== undefined || r.status != 0) return "";
  return r.stdout.trim();
}

function configure(options: string): Result<string> {
  const wanted: string = option(options, "tool_root", ".");
  const real: string = realPath(wanted);
  if (real.length == 0) return err<string>("tool_root no existe: " + wanted);
  root = real;
  return ok("");
}

// Ruta real dentro de root, o "" si no existe o se sale de ella.
function inside(relative: string): string {
  const real: string = realPath(root + "/" + relative);
  if (real == root || real.startsWith(root + "/")) return real;
  return "";
}

function call(service: string, payload: string): Result<string> {
  let arg: string = payload.trim();
  if (arg.length == 0) arg = ".";
  const real: string = inside(arg);
  if (real.length == 0) return err<string>("ruta no permitida o inexistente: " + arg);
  const info = statSync(real);
  if (info.isOk() == false) return err<string>("no se puede leer: " + arg);
  if (service == "tool:read_file") {
    if (info.value().isFile() == false) return err<string>("no es un fichero: " + arg);
    if (info.value().size > maxFile) return err<string>("fichero demasiado grande: " + arg);
    const data = readFileSync(real);
    if (data.isOk() == false) return err<string>("no se puede abrir: " + arg);
    const text: string = data.value();
    if (text.length > maxRead) return ok(text.substring(0, maxRead) + "\n[truncado a 64 KiB]");
    return ok(text);
  }
  if (service == "tool:list_dir") {
    if (info.value().isDirectory() == false) return err<string>("no es una carpeta: " + arg);
    const entries = readdirSync(real);
    if (entries.isOk() == false) return err<string>("no se puede abrir la carpeta: " + arg);
    const names: string[] = [];
    for (const name of entries.value()) {
      const child = statSync(real + "/" + name);
      names.push(child.isOk() && child.value().isDirectory() ? name + "/" : name);
    }
    names.sort();
    let out: string = "";
    for (const name of names) out = out + name + "\n";
    return ok(out);
  }
  return err<string>("servicio desconocido: " + service);
}

const describe: string = "tool:read_file: lee un fichero de texto; el argumento es su ruta relativa\n" + "tool:list_dir: lista una carpeta; el argumento es su ruta relativa (vacío = la raíz)";
onConfigure(configure);
definePlugin("tool-files", "tool:read_file,tool:list_dir", describe, call);
