// Configuración y plugins: qué servicio atiende cada librería.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "estatic:fs";
import process from "estatic:process";
import { basename, dirname, join, isAbsolute } from "estatic:path";
import { parseInt } from "estatic:number";
import { signal } from "easy-ui/ui";
import { line } from "../views";
import { option, record } from "../common";
import { pluginsFolder } from "../paths";
import { fingerprintProblem } from "./fingerprint";
import { clearQuotas } from "./usage";
import { loadPlugin, unloadPlugin, pluginDescribe, pluginName, pluginProvides, pluginSchema, pluginView, hasView, configurePlugin, callPlugin } from "../host";

interface Plugin { name: string; path: string; handle: number; services: string[]; }

let plugins: Plugin[] = [];
let schemas: string[] = [];
const noKeys: string[] = [];
/** Las teclas que atienden los plugins (servicios "key:…"); escape la reparte app.ts. */
export const pluginKeys = signal<string[]>(noKeys);
let options: string = "";
let maxSteps: number = 50;
let systemText: string = "Eres pro-agent, un agente de programación que trabaja en la terminal del usuario. Usa las herramientas para leer antes de cambiar, haz cambios pequeños y comprueba el resultado. Para buscar usa grep y glob, no bash. Responde breve.";
let confirmList: string = "write,edit,bash";
let shareKey: boolean = false;
let compactPercent: number = 80;

// Puede haber varios plugins de modelo: los servicios "llm:…" son del que esté en uso, y sin
// elegir ninguno, del primero.
let activeModel: string = "";
function isModel(plugin: constRef<Plugin>): boolean { return plugin.services.includes("llm:request") && plugin.services.includes("llm:event"); }
function modelPlugins(): Plugin[] { return plugins.filter((p: Plugin): boolean => isModel(p)); }
function useModelPlugin(name: string): void {
  if (name == activeModel) return;
  activeModel = name;
  clearQuotas();
}

function findService(service: string): number {
  if (service.startsWith("llm:")) {
    const all: Plugin[] = modelPlugins();
    const chosenOne: Plugin[] = all.filter((p: Plugin): boolean => p.name == activeModel);
    for (const plugin of (chosenOne.length > 0 ? chosenOne : all).slice(0, 1)) { if (plugin.services.includes(service)) return plugin.handle; }
    return -1;
  }
  // De una parte de la pantalla manda el último: se puede cambiar sin quitar el que había.
  const all: Plugin[] = plugins.filter((p: Plugin): boolean => p.services.includes(service));
  return all.length == 0 ? -1 : all[service.startsWith("view:") ? all.length - 1 : 0].handle;
}

// Los nombres que hay detrás de un prefijo ("tool:", "command:", "prompt:").
export function servicesOf(prefix: string): string[] {
  const out: string[] = [];
  for (const plugin of plugins) {
    for (const service of plugin.services) { if (service.startsWith(prefix)) out.push(service.substring(prefix.length)); }
  }
  return out;
}

export function hasService(service: string): boolean { return findService(service) >= 0; }
// Los que se declaran "hook:<evento>:last" van detrás de los demás, se carguen cuando se carguen: así los que vigilan
// ven lo que de verdad se va a ejecutar o a enseñar.
export function hookPlugins(event: string): number[] {
  const offering = (service: string): number[] => plugins.filter((p: Plugin): boolean => p.services.includes(service)).map((p: Plugin): number => p.handle);
  return [...offering("hook:" + event), ...offering("hook:" + event + ":last")];
}
export function hasHook(event: string): boolean { return hookPlugins(event).length > 0; }
export function callPluginHandle(handle: number, service: string, payload: string): Result<string, string> { return callPlugin(handle, service, payload); }

// Tokens que admite el modelo; 0 si no se sabe.
export function contextLimit(): number {
  const limit = callService("llm:context", "");
  return limit.isOk() ? parseInt(limit.value()) : 0;
}
// A qué porcentaje del contexto se compacta solo (0: nunca).
export function compactAt(): number { return compactPercent; }
export function stepLimit(): number { return maxSteps; }
export function basePrompt(): string { return systemText; }
export function toolDefinitions(): string { return schemas.join("\n"); }
export function needsConfirmation(tool: string): boolean {
  for (const name of confirmList.split(",")) { if (name.trim() == tool) return true; }
  return false;
}
export function allowAll(): void { confirmList = ""; }

/** Dónde quiere la persona un panel ("" si no lo dice): option panel_<nombre>. */
export function panelOption(name: string): string { return option(options, "panel_" + name, ""); }

export function toolNames(): string { return servicesOf("tool:").join(", "); }
export function commandNames(): string[] { return servicesOf("command:"); }

/** Para qué sirve la orden de un plugin: lo que dice su plugin_info ("command:<nombre>: …"). */
export function commandDetail(name: string): string {
  const start: string = "command:" + name + ": ";
  for (const plugin of plugins) {
    if (plugin.services.includes("command:" + name) == false) continue;
    for (const row of pluginDescribe(plugin.handle).split("\n")) { if (row.startsWith(start)) return row.substring(start.length); }
  }
  return "";
}

// Cambia cada vez que se carga o se quita un plugin.
export const pluginsVersion = signal<number>(0);

/** Lo que se puede poner según lo escrito (servicios "complete:…"). Si dos plugins ofrecen el mismo, vale el último. */
export function completions(payload: string): string[] {
  const all: string[] = servicesOf("complete:").filter((name: string): boolean => name != "list");
  const names: string[] = all.filter((name: string, i: number): boolean => all.indexOf(name) == i);
  const out: string[] = [];
  for (const name of names) {
    const last: Plugin[] = plugins.filter((p: Plugin): boolean => p.services.includes("complete:" + name)).slice(-1);
    for (const plugin of last) {
      const reply = callPlugin(plugin.handle, "complete:" + name, payload);
      if (reply.isOk() && reply.value().length > 0) out.push(reply.value());
    }
  }
  return out;
}

/** ¿Hay quien enseñe la lista? Sin él no hay autocompletado, tampoco el de los demás plugins. */
export function hasCompletionView(): boolean { return plugins.some((p: Plugin): boolean => p.services.includes("complete:list")); }

/** Cómo se enseña eso (la vista de "complete:list"). También vale el último. */
export function completionView(surface: string, payload: string): string {
  const last: Plugin[] = plugins.filter((p: Plugin): boolean => p.services.includes("complete:list")).slice(-1);
  return last.map((p: Plugin): string => pluginView(p.handle, surface, "complete:list", payload)).join("");
}

// Lo que los plugins añaden al prompt del sistema (servicios "prompt:…").
export function promptSections(): string {
  let out: string = "";
  for (const name of servicesOf("prompt:")) {
    const text = callService("prompt:" + name, "");
    if (text.isOk() && text.value().length > 0) out = out + "\n\n" + text.value();
  }
  return out;
}

// Lo que los plugins quieren enseñar al arrancar (servicios "start:…"), una línea cada uno.
export function startLines(): string[] {
  const out: string[] = [];
  for (const name of servicesOf("start:")) {
    const text = callService("start:" + name, "");
    if (text.isOk() && text.value().length > 0) out.push(text.value());
  }
  return out;
}

export function pluginViewOf(service: string, surface: string, payload: string): string {
  const handle: number = findService(service);
  return handle < 0 ? "" : pluginView(handle, surface, service, payload);
}

// Vuelve a pedir las definiciones de las herramientas. Se guardan porque, si
// cambian en cada petición, el proveedor pierde la caché de la conversación.
export function refreshSchemas(): void {
  pluginKeys.set(servicesOf("key:").filter((key: string): boolean => key != "escape"));
  schemas = [];
  for (const plugin of plugins) {
    const schema: string = pluginSchema(plugin.handle);
    if (schema.length > 0) schemas.push(schema);
  }
}

export function callService(service: string, payload: string): Result<string, string> {
  const handle: number = findService(service);
  if (handle < 0) return err<string>("ningún plugin ofrece " + service);
  return callPlugin(handle, service, payload);
}

// Variables de entorno que no deben ver las órdenes: las claves del modelo y las que
// digan los plugins (servicios "secrets:…").
export function hiddenVariables(): string[] {
  if (shareKey) return [];
  const services: string[] = servicesOf("secrets:").map((name: string): string => "secrets:" + name);
  const out: string[] = [];
  // Las claves de todos los modelos, no solo las del que está en uso.
  for (const plugin of modelPlugins()) {
    if (plugin.services.includes("llm:secrets") == false) continue;
    const found = callPlugin(plugin.handle, "llm:secrets", "");
    if (found.isOk() == false) continue;
    for (const name of found.value().split(",")) { if (name.length > 0 && out.includes(name) == false) out.push(name); }
  }
  for (const service of services) {
    const found = callService(service, "");
    if (found.isOk() == false) continue;
    for (const name of found.value().split(",")) { if (name.length > 0 && out.includes(name) == false) out.push(name); }
  }
  return out;
}

/** El modelo en uso, como se enseña: "deepseek-flash", o "rápido (deepseek-flash)" si está guardado con otro nombre. */
export const modelName = signal<string>("?");
const noModel: string = "sin modelo";

// Lo elegido, en orden: un modelo guardado (con sus ajustes) y, encima, un nombre suelto,
// que solo cambia el modelo y sigue con el mismo proveedor. `plugin` es el del modelo, si se
// eligió uno: "chatgpt" o "chatgpt/<modelo>".
interface Choice { name: string; settings: string; plugin: string; }
function isBase(c: constRef<Choice>): boolean { return c.settings.length > 0 || c.plugin.length > 0; }
let chosen: Choice[] = [];

/** Los nombres con los que otro pro-agent quedaría igual (--model, uno por cada uno). */
export function chosenModels(): string[] { return chosen.map((c: Choice): string => c.name); }
/** El modelo guardado en uso, o "base". */
export function savedModel(): string { return chosen.length > 0 && isBase(chosen[0]) ? chosen[0].name : "base"; }

/** Los modelos que ofrecen los plugins que llevan los suyos ("llm:models"): "chatgpt/<modelo>\tdetalle". */
export function pluginModels(): string[] {
  const out: string[] = [];
  for (const plugin of modelPlugins()) {
    if (plugin.services.includes("llm:models") == false) continue;
    const list = callPlugin(plugin.handle, "llm:models", "");
    if (list.isOk() == false) continue;
    for (const row of list.value().split("\n")) {
      if (row.length > 0) out.push(plugin.name + (row.startsWith("\t") ? "" : "/") + row);
    }
  }
  return out;
}

// El plugin de modelo que se pide con "nombre" o "nombre/modelo", o "".
function askedPlugin(name: string): string {
  for (const plugin of modelPlugins()) { if (name == plugin.name || name.startsWith(plugin.name + "/")) return plugin.name; }
  return "";
}

function applyModel(choice: Choice): Result<string, string> {
  const before: string = activeModel;
  // Los guardados son del plugin que los admite.
  if (choice.settings.length > 0) {
    for (const plugin of modelPlugins().filter((p: Plugin): boolean => p.services.includes("llm:use")).slice(0, 1)) useModelPlugin(plugin.name);
  } else if (choice.plugin.length > 0) useModelPlugin(choice.plugin);
  const done = applyTo(choice);
  if (done.isOk() == false) useModelPlugin(before);
  return done;
}

function applyTo(choice: Choice): Result<string, string> {
  if (choice.plugin.length > 0) {
    if (modelPlugins().some((p: Plugin): boolean => p.name == choice.plugin) == false) return err<string>("no está el plugin " + choice.plugin);
    const picked = callService("llm:model", choice.name.substring(choice.plugin.length + 1));
    if (picked.isOk() == false) return picked;
    const label: string = choice.plugin + (picked.value().length > 0 ? "/" + picked.value() : "");
    modelName.set(label);
    return ok(label);
  }
  if (choice.settings.length > 0 && hasService("llm:use") == false) return err<string>("el plugin del modelo no admite modelos guardados");
  const model = choice.settings.length > 0 ? callService("llm:use", choice.settings) : callService("llm:model", choice.name);
  if (model.isOk() == false) return model;
  const shown: string = choice.settings.length == 0 || choice.name == "base" || choice.name == model.value() ? model.value() : `${choice.name} (${model.value()})`;
  modelName.set(shown);
  return ok(shown);
}

// Cambia de modelo: uno guardado (plugin models) o, si no hay ninguno que se llame así, el
// nombre que le da el proveedor. "" deja el que hay. Devuelve cómo se enseña el que queda.
export function selectModel(name: string): Result<string, string> {
  if (name.length == 0) {
    if (modelName.peek() == "?" || modelName.peek() == noModel) return applyModel({ name: "", settings: "", plugin: "" });
    return ok(modelName.peek());
  }
  const found = hasService("model:find") ? callService("model:find", name) : ok<string, string>("");
  if (found.isOk() == false) return found;
  const choice: Choice = { name: name, settings: found.value(), plugin: found.value().length > 0 ? "" : askedPlugin(name) };
  const done = applyModel(choice);
  if (done.isOk() == false) return done;
  const before: Choice[] = chosen.filter((c: Choice): boolean => isBase(c));
  chosen = isBase(choice) ? [choice] : [...before, choice];
  return done;
}

// Tras cambiar un plugin, el del modelo puede ser otro o empezar de cero: se le vuelve a
// pasar lo elegido. Si no lo admite, se sigue con el suyo; devuelve por qué, o "".
export function reapplyModel(): string {
  if (hasModel() == false) { modelName.set(noModel); return "no hay ningún plugin de modelo: sin él no se puede hablar con el agente"; }
  useModelPlugin("");
  applyModel({ name: "", settings: "", plugin: "" });
  for (let i = 0; i < chosen.length; i++) {
    const again: Choice = chosen[i];
    const done = applyModel(again);
    if (done.isOk()) continue;
    chosen = [];
    useModelPlugin("");
    applyModel({ name: "", settings: "", plugin: "" });
    return `se usa ${modelName.peek()}: ${done.error()}`;
  }
  return "";
}

function openPlugin(path: string): Result<Plugin, string> {
  const altered: string = fingerprintProblem(path);
  if (altered.length > 0) return err<Plugin>(altered);
  const loaded = loadPlugin(path);
  if (loaded.isOk() == false) return err<Plugin>(loaded.error());
  const handle: number = loaded.value();
  const configured = configurePlugin(handle, options);
  if (configured.isOk() == false) { const why: string = configured.error(); unloadPlugin(handle); return err<Plugin>(why); }
  const services: string[] = [];
  for (const service of pluginProvides(handle).split(",")) { if (service.trim().length > 0) services.push(service.trim()); }
  const plugin: Plugin = { name: pluginName(handle), path: path, handle: handle, services: services };
  return ok(plugin);
}

function missingModel(list: Plugin[]): boolean {
  const has = (service: string): boolean => list.some((p: Plugin): boolean => p.services.includes(service));
  return has("llm:request") == false || has("llm:event") == false;
}

// Los que pueden ofrecer varios. Los ganchos se encadenan, los modelos se eligen, y de lo que completa y de las
// partes de la pantalla manda el último.
function shared(service: string): boolean { return ["hook:", "llm:", "complete:", "view:"].some((start: string): boolean => service.startsWith(start)); }

// Carga un plugin, también con el agente en marcha. Con `replace` ocupa el sitio
// de los que ofrecen lo mismo. Si algo falla, todo queda como estaba.
export function addPlugin(path: string, replace: boolean, starting: boolean): Result<string, string> {
  const opened = openPlugin(path);
  if (opened.isOk() == false) return err<string>(opened.error());
  const fresh: Plugin = opened.value();
  const next: Plugin[] = [];
  const old: Plugin[] = [];
  let placed: boolean = false;
  for (const plugin of plugins) {
    let clash: string = plugin.name == fresh.name ? "el nombre " + fresh.name : "";
    for (const service of fresh.services) { if (shared(service) == false && plugin.services.includes(service)) clash = "el servicio " + service; }
    if (clash.length == 0) { next.push(plugin); continue; }
    if (replace == false) {
      unloadPlugin(fresh.handle);
      return err<string>(clash + " lo ofrecen dos plugins" + (starting ? "" : ": " + plugin.name + " ya está cargado (--replace lo cambia)"));
    }
    old.push(plugin);
    if (placed == false) next.push(fresh);
    placed = true;
  }
  if (placed == false) next.push(fresh);
  plugins = next;
  pluginsVersion.set(pluginsVersion.peek() + 1);
  for (const plugin of old) unloadPlugin(plugin.handle);
  // Cargarlo a mano es volver a ponerlo.
  if (starting == false) forgetOff(path);
  return ok(fresh.name);
}

// La librería que ofrece un servicio.
export function pluginPathOf(service: string): string {
  for (const plugin of plugins) { if (plugin.services.includes(service)) return plugin.path; }
  return "";
}

/** La librería del modelo en uso. */
export function modelPath(): string {
  const handle: number = findService("llm:request");
  for (const plugin of plugins) { if (plugin.handle == handle) return plugin.path; }
  return "";
}

// El nombre del plugin cargado desde `path`, o "".
export function pluginAt(path: string): string {
  for (const plugin of plugins) { if (plugin.path == path) return plugin.name; }
  return "";
}

/** Los servicios del plugin cargado desde `path`. */
export function pluginProvidesAt(path: string): string {
  for (const plugin of plugins) { if (plugin.path == path) return plugin.services.join(", "); }
  return "";
}

/** Lo que ofrece un plugin puesto, o nada. */
export function pluginServices(name: string): string[] {
  for (const plugin of plugins) { if (plugin.name == name) return plugin.services; }
  return [];
}

export function pluginNames(): string[] { return plugins.map((p: Plugin): string => p.name); }

export function pluginPath(name: string): string {
  for (const plugin of plugins) { if (plugin.name == name) return plugin.path; }
  return "";
}

export function removePlugin(name: string): Result<string, string> {
  const next: Plugin[] = plugins.filter((p: Plugin): boolean => p.name != name);
  if (next.length == plugins.length) return err<string>("no hay ningún plugin " + name);
  const old: Plugin[] = plugins.filter((p: Plugin): boolean => p.name == name);
  plugins = next;
  pluginsVersion.set(pluginsVersion.peek() + 1);
  for (const plugin of old) unloadPlugin(plugin.handle);
  return ok(name);
}

/** Se ha borrado: ya no hay nada que volver a poner. */
export function forgetPlugin(path: string): void { forgetOff(path); }

/** ¿Hay un modelo con el que hablar? */
export function hasModel(): boolean { return missingModel(plugins) == false; }

// --- Puestos y quitados ---
//
// Quitar un plugin es dejar de cargarlo, también la próxima vez. Se apuntan en
// ~/.pro-agent/plugins.off, "ruta\tnombre\tdetalle": con eso se pueden enseñar sin cargarlos.

function offFile(): string { return (process.env["HOME"] ?? "") + "/.pro-agent/plugins.off"; }
function offRows(): string[] {
  const read = readFileSync(offFile());
  return read.isOk() ? read.value().split("\n").filter((row: string): boolean => row.split("\t").length == 3) : [];
}
function saveOff(rows: string[]): boolean {
  mkdirSync(dirname(offFile()), { recursive: true });
  return writeFileSync(offFile(), rows.map((row: string): string => row + "\n").join("")).isOk();
}
function isOff(path: string): boolean { return offRows().some((row: string): boolean => row.startsWith(path + "\t")); }
function forgetOff(path: string): void { if (isOff(path)) saveOff(offRows().filter((row: string): boolean => row.startsWith(path + "\t") == false)); }

// Para qué sirve, en una línea: lo primero que cuente de sus servicios.
function detailOf(plugin: constRef<Plugin>): string {
  for (const row of pluginDescribe(plugin.handle).split("\n")) {
    const at: number = row.indexOf(": ");
    if (at > 0) return row.substring(at + 2).replaceAll("\t", " ");
  }
  return plugin.services.join(", ");
}

/** Todos, puestos y quitados: "on" u "off", nombre y para qué sirve, separados por tabuladores. */
export function pluginCatalog(): string[] {
  const off: string[] = offRows().filter((row: string): boolean => existsSync(row.split("\t")[0]) && pluginAt(row.split("\t")[0]).length == 0);
  const all: string[] = [...plugins.map((p: Plugin): string => "on\t" + p.name + "\t" + detailOf(p)), ...off.map((row: string): string => "off\t" + row.split("\t").slice(1).join("\t"))];
  const name = (row: string): string => row.split("\t")[1];
  all.sort((a: string, b: string): number => name(a) < name(b) ? -1 : name(a) > name(b) ? 1 : 0);
  return all;
}

/** Se lo cuenta a los plugins que quieran saberlo (servicios "plugins:…"): registros on y off, "nombre\ndetalle". */
export function tellCatalog(): void {
  const names: string[] = servicesOf("plugins:");
  if (names.length == 0) return;
  const payload: string = pluginCatalog().map((row: string): string => {
    const parts: string[] = row.split("\t");
    const keys: string[] = bound.filter((s: Shortcut): boolean => s.names.includes(parts[1])).map((s: Shortcut): string => s.key + " · ");
    return record(parts[0], parts[1] + "\n" + keys.join("") + parts[2]);
  }).join("");
  for (const name of names) callService("plugins:" + name, payload);
}

/** Pone o quita un plugin, y se acuerda. */
export function switchPlugin(name: string, on: boolean): Result<string, string> {
  if (on) {
    if (pluginPath(name).length > 0) return err<string>(name + " ya está puesto");
    for (const row of offRows()) { if (row.split("\t")[1] == name) return addPlugin(row.split("\t")[0], false, false); }
    return err<string>("no hay ningún plugin quitado que se llame " + name);
  }
  const rows: string[] = plugins.filter((p: Plugin): boolean => p.name == name).map((p: Plugin): string => p.path + "\t" + name + "\t" + detailOf(p));
  if (rows.length == 0) return err<string>("no hay ningún plugin puesto que se llame " + name);
  if (saveOff([...offRows().filter((row: string): boolean => row.split("\t")[0] != rows[0].split("\t")[0]), rows[0]]) == false) return err<string>("no se puede escribir en " + offFile());
  return removePlugin(name);
}

export function pluginList(): string {
  return plugins.map((p: Plugin): string => line("title", p.name) + line("dim", p.services.join(", ") + (hasView(p.handle) ? " · con vista" : ""))).join("");
}

// En un proceso aparte: carga solo ese plugin y atiende un servicio suyo.
export function runWorker(configPath: string, extra: string, pluginPath: string, service: string, payload: string): Result<string, string> {
  const read = readConfig(configPath);
  if (read.isOk() == false) return err<string>(read.error());
  options = options + extra;
  const opened = openPlugin(pluginPath);
  if (opened.isOk() == false) return err<string>(opened.error());
  return callPlugin(opened.value().handle, service, payload);
}

// `path` debe ser absoluta: las rutas de los plugins son relativas a su carpeta.
// `extra` son opciones de la línea de órdenes ("clave=valor\\n"), que se suman.
export function loadConfig(path: string, extra: string): Result<boolean, string> {
  const read = readConfig(path);
  if (read.isOk() == false) return err<boolean>(read.error());
  options = options + extra;
  for (const pluginPath of read.value()) {
    if (isOff(pluginPath)) continue;
    const added = addPlugin(pluginPath, false, true);
    if (added.isOk() == false) return err<boolean>(added.error());
  }
  return ok(true);
}

// Los instalados con /plugin install. Uno roto no impide arrancar: devuelve qué ha fallado.
export function loadInstalled(): string[] {
  const problems: string[] = [];
  const found = readdirSync(pluginsFolder());
  if (found.isOk() == false) return problems;
  const names: string[] = found.value().filter((name: string): boolean => name.startsWith(".") == false);
  names.sort();
  for (const name of names) {
    const path: string = pluginsFolder() + "/" + name + "/plugin.so";
    if (existsSync(path) == false || isOff(path)) continue;
    const added = addPlugin(path, false, true);
    if (added.isOk() == false) problems.push(`no se carga el plugin ${name}: ${added.error()} (/plugin update ${name} o /plugin remove ${name})`);
  }
  return problems;
}

// Los atajos que quitan y ponen plugins (key). Los lee shortcuts.ts.
export interface Shortcut { key: string; names: string[]; }
let bound: Shortcut[] = [];
let keyRows: string[] = [];
let keyRowsWhere: string[] = [];
export function keyLines(): string[] { return keyRows; }
export function keyWhere(): string[] { return keyRowsWhere; }
export function setShortcuts(all: Shortcut[]): void { bound = all; }
export function shortcuts(): Shortcut[] { return bound; }

// Las líneas de la matriz de la pantalla (columns, row, narrow) y dónde están. Las lee layout.ts.
let matrix: string[] = [];
let matrixWhere: string[] = [];
export function layoutLines(): string[] { return matrix; }
export function layoutWhere(): string[] { return matrixWhere; }

// Lee las opciones y devuelve los plugins que hay que cargar.
function readConfig(path: string): Result<string[], string> {
  const text = readFileSync(path);
  if (text.isOk() == false) return err<string[]>("no se puede leer " + path);
  const baseDir: string = dirname(path);
  const paths: string[] = [];
  const own: string[] = [];
  let at: number = 0;
  for (const rawLine of text.value().split("\n")) {
    at = at + 1;
    const line: string = rawLine.trim();
    if (line.length == 0 || line.startsWith("#")) continue;
    const space: number = line.indexOf(" ");
    const command: string = space < 0 ? line : line.substring(0, space);
    const rest: string = space < 0 ? "" : line.substring(space + 1).trim();
    if (command == "plugin") {
      paths.push(isAbsolute(rest) ? rest : join(baseDir, rest));
    } else if (command == "option") {
      const split: number = rest.indexOf(" ");
      const key: string = split < 0 ? rest : rest.substring(0, split);
      const value: string = split < 0 ? "" : rest.substring(split + 1).trim();
      if (key == "max_steps") maxSteps = parseInt(value);
      else if (key == "system") systemText = value;
      else if (key == "confirm") confirmList = value == "none" ? "" : value;
      else if (key == "compact_at") compactPercent = parseInt(value);
      else if (key == "share_key") shareKey = value == "on";
      options = options + key + "=" + value + "\n";
    } else if (command == "columns" || command == "row" || command == "narrow") {
      matrix.push(line.split("#")[0].replaceAll("\t", " "));
      matrixWhere.push(basename(path) + ":" + numberToString(at));
    } else if (command == "key") {
      keyRows.push(line.split("#")[0].replaceAll("\t", " "));
      keyRowsWhere.push(basename(path) + ":" + numberToString(at));
    } else if (command == "allow" || command == "ask" || command == "deny") {
      options = options + command + "=" + rest + "\n";
    } else {
      own.push(command);
      options = options + command + "=" + rest.split("#")[0].trim() + "\n";
    }
  }
  // «<plugin> …» es para ese plugin, que sabe lo que significa; también si está quitado.
  for (const name of own) {
    if (paths.some((p: string): boolean => basename(p).split(".")[0] == "lib" + name) == false && existsSync(pluginsFolder() + "/" + name) == false) return err<string[]>("orden desconocida en " + path + ": " + name);
  }
  // Para el que quiera cambiar la suya.
  options = options + "config_file=" + path + "\n";
  return ok(paths);
}
