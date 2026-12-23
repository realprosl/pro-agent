// Una copia de cada fichero antes de que lo cambie write o edit, para poder volver atrás. Servicios:
//
//   hook:tool.check   guarda cómo está el fichero
//   hook:tool.done    si se ha cambiado, se queda la copia; si no, se tira
//   command:undo      /undo: deshace el último cambio; /undo list: los que hay; /undo force: aunque lo hayas tocado después
//
// Van en ~/.pro-agent/checkpoints/<carpeta>/<cuándo>/ (path, before si existía y after), una semana. Lo que cambie bash no
// se guarda: para eso, git.
import process from "estatic:process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { dirname } from "estatic:path";
import { option, parseTranscript } from "../common";
import { field } from "../views";
import { realPath, resolveInside } from "../paths";

let root: string = ".";
let pending: string = "";      // la copia de la llamada que se está decidiendo
let count: number = 0;

@dlexport("plugin_info") function info(): string { return "checkpoint\nhook:tool.check:last,hook:tool.done,command:undo\ncommand:undo: deshace el último cambio del agente en un fichero"; }

function folder(): string { return (process.env["HOME"] ?? "") + "/.pro-agent/checkpoints/" + root.replaceAll("/", "_"); }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  root = realPath(option(options, "tool_root", "."));
  if (root.length == 0) return err<string>("tool_root no existe");
  spawnSync("find", [folder(), "-mindepth", "1", "-maxdepth", "1", "-type", "d", "-mtime", "+7", "-exec", "rm", "-rf", "{}", "+"]);
  return ok("");
}

function drop(): void {
  if (pending.length > 0) rmSync(pending, { recursive: true });
  pending = "";
}

function save(path: string): string {
  drop();
  const real = resolveInside(root, path);
  // Fuera del proyecto la herramienta no escribe: ya dará su error.
  if (real.isOk() == false) return "pass";
  count = count + 1;
  // Por orden de llegada, también con varios pro-agent en la misma carpeta.
  const slot: string = folder() + "/" + numberToString(Date.now()) + "-" + numberToString(process.pid) + "-" + numberToString(count);
  spawnSync("/bin/sh", ["-c", "umask 077; mkdir -p \"$1\"", "sh", slot]);
  const kept: boolean = existsSync(real.value()) == false || copyFileSync(real.value(), slot + "/before").isOk();
  if (kept == false || writeFileSync(slot + "/path", real.value()).isOk() == false) {
    rmSync(slot, { recursive: true });
    return "ask\nno se ha podido guardar una copia de " + path + ": no se podrá deshacer";
  }
  pending = slot;
  return "pass";
}

function settle(how: string, result: string): void {
  if (pending.length == 0) return;
  const path = readFileSync(pending + "/path");
  if (how == "denied" || result.startsWith("error:") || path.isOk() == false || copyFileSync(path.value(), pending + "/after").isOk() == false) { drop(); return; }
  pending = "";
}

function slots(): string[] {
  const found = readdirSync(folder());
  if (found.isOk() == false) return [];
  const all: string[] = found.value().filter((name: string): boolean => existsSync(folder() + "/" + name + "/after"));
  // Los milisegundos tienen siempre las mismas cifras; dentro de uno manda el número de orden.
  const order = (name: string): string => name.split("-")[0] + "-" + name.split("-")[2].padStart(9, "0");
  all.sort((a: string, b: string): number => order(a) < order(b) ? -1 : 1);
  return all.map((name: string): string => folder() + "/" + name);
}

function text(path: string): string {
  const read = readFileSync(path);
  return read.isOk() ? read.value().trim() : "";
}
function short(path: string): string { return path.startsWith(root + "/") ? path.substring(root.length + 1) : path; }
function same(a: string, b: string): boolean { return spawnSync("cmp", ["-s", a, b]).status == 0; }

function undo(force: boolean): Result<string> {
  const all: string[] = slots();
  if (all.length == 0) return ok("done\nNo hay nada que deshacer.");
  const slot: string = all[all.length - 1];
  const path: string = text(slot + "/path");
  if (force == false && same(path, slot + "/after") == false) return ok("done\n" + short(path) + " ha cambiado después de que lo tocara el agente, y deshacer perdería eso. /undo force lo deshace igual.");
  // El sitio puede haber cambiado desde entonces (un enlace, una carpeta que ya no está).
  const real = resolveInside(root, path);
  if (real.isOk() == false || real.value() != path) return err<string>("ya no se puede escribir en " + short(path));
  const existed: boolean = existsSync(slot + "/before");
  if (existed) mkdirSync(dirname(path), { recursive: true });
  // copyFileSync no escribe encima de uno que ya está; cp sí, y le deja sus permisos.
  const done: boolean = existed ? spawnSync("cp", ["--", slot + "/before", path]).status == 0 : rmSync(path).isOk();
  if (done == false) return err<string>("no se puede deshacer el cambio de " + short(path));
  rmSync(slot, { recursive: true });
  return ok("done\n" + (existed ? "Como estaba: " : "Borrado, porque lo había creado el agente: ") + short(path) + (all.length > 1 ? "\nQuedan " + numberToString(all.length - 1) + " cambios que se pueden deshacer." : ""));
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const values: string[] = parsed.value().contents;
  if (service == "command:undo") {
    const asked: string = values[0].trim();
    if (asked == "list") {
      const all: string[] = slots();
      return ok("done\n" + (all.length == 0 ? "No hay nada que deshacer." : "Del más antiguo al más nuevo:\n" + all.slice(-20).map((slot: string): string => "· " + short(text(slot + "/path")) + (existsSync(slot + "/before") ? "" : " (nuevo)")).join("\n")));
    }
    return asked.length > 0 && asked != "force" ? err<string>("uso: /undo · /undo list · /undo force") : undo(asked == "force");
  }
  if (values.length < 4 && service == "hook:tool.done") return err<string>("faltan datos");
  if (values.length < 2) return err<string>("faltan datos");
  if (values[0] != "write" && values[0] != "edit") return ok("pass");
  if (service == "hook:tool.check") return ok(save(field(values[1], "path")));
  if (service == "hook:tool.done") { settle(values[2], values[3]); return ok("pass"); }
  return err<string>("servicio desconocido: " + service);
}
