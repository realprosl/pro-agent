// Órdenes "/" que tratan con plugins: lo que hace /plugin y las que ofrecen ellos
// (servicios "command:<nombre>").
import { activeRoot } from "easy-ui/lib/core/component";
import { spawnSync } from "estatic:child_process";
import { parseInt } from "estatic:number";
import { exit, go, listen, openUrl } from "easy-ui/ui";
import { parseTranscript, record } from "../common";
import { addEntry, clearScreen, sessionPath } from "./state";
import { clearSubagents } from "./subagents";
import { compact, phase, reset, resume, runTask, submitSoon } from "./agent";
import { takeRecords } from "./attachments";
import { showWindow } from "./panels";
import { openChoice } from "./choice";
import { awaitCallback, takeCallback } from "./callback";
import { installPlugin, confirmInstall, discardInstall, updatePlugin, uninstallPlugin, trustPlugin } from "./plugin_install";
import { changed, perform, turn } from "./actions";
import { refreshSystem } from "./system";
import { addPlugin, removePlugin, pluginList, pluginPath, callService, hasService, selectModel, savedModel, pluginModels, commandNames, toolNames } from "./registry";

// Ruta absoluta de lo que se escribe en la entrada (admite "~/").
function absolute(path: string): string {
  const r = spawnSync("/bin/sh", ["-c", "case $1 in '~/'*) set -- \"$HOME/${1#??}\";; esac; realpath -- \"$1\"", "sh", path]);
  return r.status == 0 ? r.stdout.trim() : "";
}

export function pluginCommand(text: string): void {
  const words: string[] = text.split(" ").filter((word: string): boolean => word.length > 0);
  if (words.length == 0) { addEntry("view", pluginList()); return; }
  const replace: boolean = words.includes("--replace");
  const rest: string = words.slice(1).filter((word: string): boolean => word != "--replace").join(" ");
  if (words[0] == "load" && rest.length > 0) {
    const path: string = absolute(rest);
    if (path.length == 0) { addEntry("error", `no existe ${rest}`); return; }
    changed(addPlugin(path, replace, false), `cargado. Para tenerlo siempre, añade «plugin ${path}» a tui.conf`);
    return;
  }
  if (words[0] == "reload" && rest.length > 0) {
    const path: string = pluginPath(rest);
    if (path.length == 0) { addEntry("error", `no hay ningún plugin ${rest}`); return; }
    changed(addPlugin(path, true, false), "recargado");
    return;
  }
  if (words[0] == "unload" && rest.length > 0) { changed(removePlugin(rest), "descargado"); return; }
  if ((words[0] == "on" || words[0] == "off") && rest.length > 0) { turn(rest, words[0] == "on"); return; }
  if (words[0] == "install") { installPlugin(words.slice(1).join(" ")); return; }
  if (words[0] == "confirm") { confirmInstall(); return; }
  if (words[0] == "discard") { discardInstall(); return; }
  if (words[0] == "update" && rest.length > 0) { updatePlugin(rest); return; }
  if (words[0] == "remove" && rest.length > 0) { uninstallPlugin(rest); return; }
  if (words[0] == "trust" && rest.length > 0) { trustPlugin(rest); return; }
  addEntry("error", "uso: /plugin · /plugin on nombre · /plugin off nombre · /plugin install usuario/repo [nombre] · /plugin update nombre · /plugin remove nombre · /plugin trust nombre\n/plugin load ruta.so [--replace] · /plugin reload nombre · /plugin unload nombre");
}

export function hasCommand(name: string): boolean { return hasService("command:" + name); }

// La carga son registros: args (lo escrito) y, tras un "exec", result ("código\nsalida").
// El plugin responde:
//   done\n<texto>               se enseña (con su vista, si la tiene)
//   send\n<mensaje>             se envía al modelo como si lo escribiera el usuario
//   do\n<registros>             cosas del núcleo: otra conversación, compactar… (abajo)
//   attach\n<registros>         se adjunta al mensaje que se está escribiendo (attachments.ts)
//   open\n<nombre>              abre una ventana suya (panels.ts)
//   choose\n<título>\n<registros>  una lista para elegir; cada opción es otra orden (choice.ts)
//   callback\n<puerto>\n<ruta>\n<texto>   enseña el texto y espera a que el navegador vuelva a esa ruta de
//                               127.0.0.1 (para entrar en una cuenta); se le vuelve a llamar con el
//                               registro callback, lo que traía la dirección (callback.ts)
//   exec\n<segundos>\n<orden>   se ejecuta sin bloquear y se le vuelve a llamar con result
// /models recibe además los modelos que traen otros plugins: registros available ("nombre\ndetalle").
function availableModels(): string { return pluginModels().map((row: string): string => record("available", row.replace("\t", "\n"))).join(""); }
// /model sin nombre acaba en la lista de /models.
let toModels: boolean = false;

export function runPlugin(name: string, args: string): void {
  const extra: string = name == "models" ? availableModels() : "";
  // Y las que cuentan lo que hay, lo que hay.
  const known: string = name != "help" && name != "tools" ? "" : commandNames().map((c: string): string => record("command", c)).join("") + toolNames().split(", ").map((t: string): string => record("tool", t)).join("");
  toModels = false;
  step(name, record("args", args) + (name == "history" ? record("session", sessionPath()) : "") + extra + known);
  if (toModels) step("models", record("args", "") + availableModels());
}

// La orden que espera al navegador.
let waitingName: string = "";
let waitingPayload: string = "";

/** Si el navegador ha vuelto, sigue la orden que lo esperaba. Lo llama main.ts cada poco. */
export function resumeCallback(): void {
  const query: string = takeCallback();
  if (query.length > 0) step(waitingName, waitingPayload + record("callback", query));
}

function step(name: string, payload: string): void {
  const called = callService("command:" + name, payload);
  if (called.isOk() == false) { addEntry("error", called.error()); refreshSystem(); return; }
  const reply: string = called.value();
  if (reply.startsWith("exec\n")) {
    const rest: string = reply.substring(5);
    const eol: number = rest.indexOf("\n");
    runTask("/" + name, rest.substring(eol + 1), parseInt(rest.substring(0, eol)), (code: number, output: string, cancelled: boolean): void => {
      const back: string = payload + record("result", numberToString(code) + "\n" + output);
      // Cancelado: se le avisa para que recoja, pero ya no se enseña nada.
      if (cancelled) callService("command:" + name, back);
      else step(name, back);
    });
    return;
  }
  if (reply.startsWith("do\n")) { runOrders(reply.substring(3)); return; }
  refreshSystem();
  if (reply.startsWith("send\n")) { submitSoon(reply.substring(5), []); return; }
  if (reply.startsWith("choose\n")) { openChoice(reply.substring(7), savedModel()); return; }
  if (reply.startsWith("open\n")) { if (showWindow(reply.substring(5)) == false) addEntry("error", "no hay ninguna ventana " + reply.substring(5)); return; }
  if (reply.startsWith("callback\n")) {
    const parts: string[] = reply.split("\n");
    const waiting = awaitCallback(parseInt(parts[1]), parts[2]);
    if (waiting.isOk() == false) { addEntry("error", waiting.error()); return; }
    waitingName = name;
    waitingPayload = payload;
    // Una primera línea con una dirección es la que hay que abrir, en el equipo de quien lo pide.
    const url: string = parts[3].startsWith("https://") ? parts[3] : "";
    const far: boolean = listen("");
    if (url.length > 0 && openUrl(url) == false) spawnSync("/bin/sh", ["-c", "{ xdg-open \"$1\" || open \"$1\"; } >/dev/null 2>&1 </dev/null &", "sh", url]);
    addEntry("command", "command:" + name + " " + parts.slice(url.length > 0 ? 4 : 3).join("\n") + (url.length > 0 ? "\nSi no se abre: " + url : "") + (far ? "\nAl final irá a una página de 127.0.0.1 que no carga: copia su dirección y pégala aquí, donde escribes." : ""));
    return;
  }
  if (reply.startsWith("attach\n")) { takeRecords(reply.substring(7)); return; }
  if (reply.startsWith("done\n")) { addEntry("command", "command:" + name + " " + reply.substring(5)); return; }
  addEntry("error", "respuesta del plugin no reconocida");
}

// --- Las que hace el núcleo ---
//
// Lo que puede pedir una orden de un plugin respondiendo "do\n<registros>" (ver plugins/commands.ts):
//
//   new / clear / quit / web        compact   qué conservar        model    cuál ("" para elegir)
//   plugin   lo que sigue a /plugin
//
// y los registros de actions.ts.

// Con --serve, lo que no viene de ninguna pantalla (un mensaje de WhatsApp, un proceso) no lo apaga.
let serving: boolean = false;
export function setServing(): void { serving = true; }

// Abre la versión web y devuelve su dirección. La pone main.ts.
let openWeb: () => Result<string, string> = (): Result<string, string> => err<string>("no hay versión web");
export function setWeb(open: () => Result<string, string>): void { openWeb = open; }

function web(): void {
  const open = openWeb;
  const url = open();
  addEntry(url.isOk() ? "info" : "error", url.isOk() ? `ábrelo en el navegador: ${url.value()}` : url.error());
}

function model(name: string): void {
  // Sin nombre, a elegir.
  if (name.length == 0 && phase.peek() == "idle" && hasCommand("models")) { toModels = true; return; }
  const chosen = selectModel(name);
  addEntry(chosen.isOk() ? "info" : "error", chosen.isOk() ? `modelo: ${chosen.value()}` : chosen.error());
}

export function runOrders(records: string): void {
  const parsed = parseTranscript(records);
  if (parsed.isOk() == false) { addEntry("error", "respuesta del plugin no reconocida"); return; }
  const values: string[] = parsed.value().contents;
  const kinds: string[] = parsed.value().roles;
  for (let i = 0; i < kinds.length; i++) {
    const kind: string = kinds[i];
    if (kind == "quit") { if (serving && activeRoot().id == 0) addEntry("info", "el servidor no se apaga desde un plugin"); else exit(); }
    else if (kind == "go") go(values[i]);
    else if (kind == "web") web();
    else if (kind == "model") model(values[i]);
    else if (kind == "new") reset();
    else if (kind == "resume") resume(values[i]);
    else if (kind == "clear") { clearScreen(); clearSubagents(); }
    else if (kind == "compact") compact(values[i]);
    else if (kind == "plugin") pluginCommand(values[i]);
    else perform(record(kind, values[i]));
  }
}
