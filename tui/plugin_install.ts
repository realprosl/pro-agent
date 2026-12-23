// /plugin install, update y remove: plugins de un repositorio o de una carpeta. Se
// descargan aparte, se pregunta antes de compilar (compilar ya ejecuta cosas suyas, y el
// plugin tendrá todos los permisos de la persona) y solo si cargan ocupan su sitio:
//
//   ~/.pro-agent/plugins/<nombre>/   plugin.so, src/ y origen (para update)
//
// El repositorio lleva plugin.ts o, si son varios, plugins/*.ts. Pueden importar las ayudas
// de pro-agent como "pro-agent/common", "pro-agent/views"…
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "estatic:fs";
import { basename, dirname } from "estatic:path";
import { spawnSync } from "estatic:child_process";
import process from "estatic:process";
import { shellQuote } from "../common";
import { pluginsFolder, realPath, resolveInside } from "../paths";
import { Request, parseRequest, cloneCommand } from "../sources";
import { addEntry } from "./state";
import { runTask } from "./agent";
import { offerChoice } from "./choice";
import { subagentProgram } from "./subagent";
import { addPlugin, forgetPlugin, pluginAt, pluginPath, removePlugin } from "./registry";
import { changed } from "./actions";
import { forgetFingerprint, saveFingerprint } from "./fingerprint";

// Lo que espera confirmación.
interface Pending { name: string; file: string; folder: string; origin: string; }
const none: Pending = { name: "", file: "", folder: "", origin: "" };
let pending: Pending = none;

export function draft(): string { return (process.env["HOME"] ?? "") + "/.pro-agent/tmp/plugin-" + numberToString(process.pid); }
export function installedAt(name: string): string { return pluginsFolder() + "/" + name; }

function forget(): void {
  pending = none;
  rmSync(draft(), { recursive: true });
}

function stop(why: string): void {
  forget();
  addEntry("error", why);
}

function list(program: string, args: string[]): string[] {
  return spawnSync(program, args).stdout.split("\n").filter((line: string): boolean => line.length > 0);
}

export function validName(name: string): boolean {
  return name.length > 0 && name.length <= 64 && name.startsWith(".") == false && name.split("").every((c: string): boolean => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || c == "-" || c == "_" || c == ".");
}

// Las fuentes de pro-agent, junto al ejecutable: las ayudas que importan los plugins.
export function sources(): string { return dirname(dirname(subagentProgram()[0])); }

// Lo que falta para poder compilar, o "".
export function buildMissing(): string {
  if (spawnSync("/bin/sh", ["-c", "command -v etsc"]).status != 0) return "para compilar el plugin hace falta etsc en el PATH";
  return existsSync(sources() + "/common.ts") ? "" : "no están las fuentes de pro-agent en " + sources() + ": hacen falta para compilar plugins";
}

// Lo que los plugins importan de aquí.
export function aliases(folder: string): string { return " --alias pro-agent " + shellQuote(sources()) + easyUi(folder); }

export function buildOrder(folder: string, file: string): string {
  return "cd " + shellQuote(folder) + " && { [ ! -f estatic.config.json ] || etsc install; } && etsc build " + shellQuote(file) + " --shared --no-progress" + aliases(folder) + " --binary " + shellQuote(draft() + "/plugin.so");
}

// El easy-ui de pro-agent, para los plugins con panel; si el suyo trae otro, manda ese. Antes se
// llamaba easy-tui, y los plugins de entonces siguen valiendo.
function easyUi(folder: string): string {
  const own = readFileSync(folder + "/estatic.config.json");
  if (own.isOk() && (own.value().includes("easy-tui") || own.value().includes("easy-ui"))) return "";
  const found: string[] = list("find", [sources() + "/.build/deps", "-maxdepth", "1", "-name", "easy-ui@*"]);
  return found.length == 0 ? "" : " --alias easy-ui " + shellQuote(found[0]) + " --alias easy-tui " + shellQuote(found[0]);
}

export function installPlugin(text: string): void {
  const usage: string = "uso: /plugin install <usuario/repo | url | carpeta> [nombre]";
  const parsed = parseRequest(text, usage);
  if (parsed.isOk() == false) { addEntry("error", parsed.error()); return; }
  const request: Request = parsed.value();
  if (request.toProject) { addEntry("error", usage); return; }
  const missing: string = buildMissing();
  if (missing.length > 0) { addEntry("error", missing); return; }
  forget();
  let origin: string = text.trim().split(" ")[0];
  let order: string = cloneCommand(request, draft() + "/src");
  if (request.local) {
    origin = realPath(request.path);
    if (origin.length == 0) { addEntry("error", "no existe " + request.path); return; }
    order = "mkdir -p " + shellQuote(draft()) + " && cp -R -- " + shellQuote(origin) + " " + shellQuote(draft() + "/src");
  }
  const inside: string = request.local ? "" : request.path;
  const called: string = basename(request.local ? origin : inside.length > 0 ? inside : request.url, ".git");
  const wanted: string = request.wanted;
  runTask("/plugin install", "echo '- descargando' >&3\n" + order, 300, (code: number, output: string, cancelled: boolean): void => {
    if (cancelled) { forget(); return; }
    if (code != 0) { stop("no se ha podido descargar " + origin + "\n" + output.trim()); return; }
    review(origin, inside, called, wanted);
  });
}

// Lo descargado: qué plugins trae y, si está claro cuál, preguntar.
function review(origin: string, inside: string, called: string, wanted: string): void {
  const root: string = realPath(draft() + "/src");
  const resolved = resolveInside(root, inside.length == 0 ? "." : inside);
  if (resolved.isOk() == false) { stop(resolved.error()); return; }
  const folder: string = resolved.value();
  // Un enlace podría apuntar a cualquier fichero de la persona.
  if (list("find", [root, "-type", "l"]).length > 0) { stop("no se instala: lleva enlaces simbólicos"); return; }
  const single: boolean = existsSync(folder + "/plugin.ts");
  const files: string[] = single ? ["plugin.ts"] : list("find", [folder + "/plugins", "-maxdepth", "1", "-type", "f", "-name", "*.ts"]).map((path: string): string => "plugins/" + basename(path));
  files.sort();
  const nameOf = (file: string): string => single ? called : basename(file, ".ts");
  const found: string[] = files.filter((file: string): boolean => wanted.length == 0 || nameOf(file) == wanted);
  if (files.length == 0) { stop("ahí no hay ningún plugin: se busca plugin.ts o plugins/*.ts"); return; }
  if (found.length == 0) { stop("no hay ningún plugin " + wanted + "; hay: " + files.map(nameOf).join(", ")); return; }
  if (found.length > 1) {
    forget();
    addEntry("info", `Hay ${found.length} plugins: ${found.map(nameOf).join(", ")}. Repite la orden con el nombre de uno.`);
    return;
  }
  const name: string = nameOf(found[0]);
  if (validName(name) == false) { stop("nombre de plugin no válido: " + name); return; }
  pending = { name: name, file: found[0], folder: folder, origin: origin + " " + name };
  const commit: string = spawnSync("git", ["-C", root, "log", "-1", "--format=%h del %cs, %an"]).stdout.trim();
  const code: string[] = list("find", [folder, "-name", ".git", "-prune", "-o", "-type", "f", "-name", "*.ts", "-print"]);
  const extra: string = existsSync(folder + "/estatic.config.json") ? "\nTrae estatic.config.json: puede descargar dependencias y cambiar cómo se compila." : "";
  addEntry("info", `${name}, de ${origin}` + (commit.length > 0 ? ` (${commit})` : "") + `\nEl código (${code.length} ${code.length == 1 ? "fichero" : "ficheros"} .ts) está en ${folder}, por si quieres leerlo antes.${extra}`);
  const update: boolean = existsSync(installedAt(name));
  offerChoice("¿Compilar e instalar " + name + "?", [
    { label: "No", command: "/plugin discard", detail: "lo borra sin compilar nada" },
    { label: update ? "Actualizar" : "Instalar", command: "/plugin confirm", detail: "es código nativo: podrá hacer todo lo que puedes hacer tú" }
  ], "No", "/plugin discard");
}

export function discardInstall(): void {
  if (pending.name.length == 0) { addEntry("error", "no hay ninguna instalación pendiente"); return; }
  addEntry("info", pending.name + ": no se instala");
  forget();
}

export function confirmInstall(): void {
  if (pending.name.length == 0) { addEntry("error", "no hay ninguna instalación pendiente"); return; }
  const order: string = buildOrder(pending.folder, pending.file);
  runTask("/plugin install", "echo '- compilando " + pending.name + "' >&3\n" + order, 900, (code: number, output: string, cancelled: boolean): void => {
    if (cancelled) { forget(); return; }
    if (code != 0 || existsSync(draft() + "/plugin.so") == false) { stop("no compila:\n" + output.trim()); return; }
    const added = settle(pending.name, pending.origin);
    if (added.isOk() == false) stop(added.error());
    pending = none;
  });
}

// Lo compilado ocupa su sitio y se carga. Si no carga, vuelve lo que hubiera.
export function settle(name: string, origin: string): Result<string, string> {
  const target: string = installedAt(name);
  const before: string = pluginsFolder() + "/.antes-" + name;
  const update: boolean = existsSync(target);
  rmSync(draft() + "/src/.git", { recursive: true });
  mkdirSync(pluginsFolder(), { recursive: true });
  rmSync(before, { recursive: true });
  const written: boolean = writeFileSync(draft() + "/origen", origin + "\n").isOk();
  const kept: boolean = update == false || renameSync(target, before).isOk();
  if (written == false || kept == false || renameSync(draft(), target).isOk() == false) {
    if (update && existsSync(target) == false) renameSync(before, target);
    return err<string>("no se puede escribir en " + pluginsFolder());
  }
  saveFingerprint(target + "/plugin.so");
  const added = addPlugin(target + "/plugin.so", update && pluginAt(target + "/plugin.so").length > 0, false);
  if (added.isOk() == false) {
    rmSync(target, { recursive: true });
    if (update) { renameSync(before, target); saveFingerprint(target + "/plugin.so"); }
    else forgetFingerprint(name);
    return added;
  }
  rmSync(before, { recursive: true });
  changed(added, (update ? "actualizado" : "instalado") + `. Se carga solo al abrir pro-agent; para quitarlo, /plugin remove ${name}`);
  return added;
}

export function originOf(name: string): string {
  const origin = readFileSync(installedAt(name) + "/origen");
  return origin.isOk() ? origin.value().trim() : "";
}

// La carpeta de un plugin instalado, por su nombre o por el de la carpeta; "" si no está.
function folderOf(name: string): string {
  if (validName(name) && existsSync(installedAt(name))) return installedAt(name);
  const path: string = pluginPath(name);
  return path.startsWith(pluginsFolder() + "/") ? dirname(path) : "";
}

export function updatePlugin(name: string): void {
  const folder: string = folderOf(name);
  const origin = readFileSync(folder + "/origen");
  if (folder.length == 0 || origin.isOk() == false) { addEntry("error", "no está instalado con /plugin install: " + name); return; }
  if (origin.value().trim() == "agente") { addEntry("error", name + " lo escribió el agente: pídele a él los cambios"); return; }
  installPlugin(origin.value().trim());
}

export function uninstallPlugin(name: string): void {
  const folder: string = folderOf(name);
  if (folder.length == 0) { addEntry("error", "no está instalado con /plugin install: " + name + " (los demás se quitan de tui.conf)"); return; }
  const loaded: string = pluginAt(folder + "/plugin.so");
  if (loaded.length == 0) forgetPlugin(folder + "/plugin.so");
  const removed = loaded.length > 0 ? removePlugin(loaded) : ok<string, string>(name);
  if (removed.isOk()) { rmSync(folder, { recursive: true }); forgetFingerprint(basename(folder)); }
  changed(removed, "quitado");
}

/** La persona da por bueno un plugin instalado que ha cambiado, y se carga. */
export function trustPlugin(name: string): void {
  const folder: string = folderOf(name);
  const path: string = folder + "/plugin.so";
  if (folder.length == 0 || existsSync(path) == false) { addEntry("error", "no está instalado con /plugin install: " + name); return; }
  if (saveFingerprint(path) == false) { addEntry("error", "no se puede apuntar la huella de " + name); return; }
  changed(addPlugin(path, pluginAt(path).length > 0, false), "se da por bueno como está ahora, y queda cargado");
}
