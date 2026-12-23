// Órdenes "/" que tratan con plugins: /plugin, del núcleo, y las que ofrecen ellos
// (servicios "command:<nombre>").
import { spawnSync } from "estatic:child_process";
import { parseInt } from "estatic:number";
import { record } from "../common";
import { addEntry } from "./state";
import { runTask, submit } from "./agent";
import { takeRecords } from "./attachments";
import { showWindow } from "./panels";
import { openChoice } from "./choice";
import { awaitCallback, takeCallback } from "./callback";
import { installPlugin, confirmInstall, discardInstall, updatePlugin, uninstallPlugin } from "./plugin_install";
import { changed, turn } from "./actions";
import { refreshSystem } from "./system";
import { addPlugin, removePlugin, pluginList, pluginPath, callService, hasService, savedModel, pluginModels } from "./registry";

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
  addEntry("error", "uso: /plugin · /plugin on nombre · /plugin off nombre · /plugin install usuario/repo [nombre] · /plugin update nombre · /plugin remove nombre\n/plugin load ruta.so [--replace] · /plugin reload nombre · /plugin unload nombre");
}

export function hasCommand(name: string): boolean { return hasService("command:" + name); }

// La carga son registros: args (lo escrito) y, tras un "exec", result ("código\nsalida").
// El plugin responde:
//   done\n<texto>               se enseña (con su vista, si la tiene)
//   send\n<mensaje>             se envía al modelo como si lo escribiera el usuario
//   attach\n<registros>         se adjunta al mensaje que se está escribiendo (attachments.ts)
//   open\n<nombre>              abre una ventana suya (panels.ts)
//   choose\n<título>\n<registros>  una lista para elegir; cada opción es otra orden (choice.ts)
//   callback\n<puerto>\n<ruta>\n<texto>   enseña el texto y espera a que el navegador vuelva a esa ruta de
//                               127.0.0.1 (para entrar en una cuenta); se le vuelve a llamar con el
//                               registro callback, lo que traía la dirección (callback.ts)
//   exec\n<segundos>\n<orden>   se ejecuta sin bloquear y se le vuelve a llamar con result
// /models recibe además los modelos que traen otros plugins: registros available ("nombre\ndetalle").
export function runPlugin(name: string, args: string): void {
  const extra: string[] = name == "models" ? pluginModels().map((row: string): string => record("available", row.replace("\t", "\n"))) : [];
  step(name, record("args", args) + extra.join(""));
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
  refreshSystem();
  if (reply.startsWith("send\n")) { submit(reply.substring(5), []); return; }
  if (reply.startsWith("choose\n")) { openChoice(reply.substring(7), savedModel()); return; }
  if (reply.startsWith("open\n")) { if (showWindow(reply.substring(5)) == false) addEntry("error", "no hay ninguna ventana " + reply.substring(5)); return; }
  if (reply.startsWith("callback\n")) {
    const parts: string[] = reply.split("\n");
    const waiting = awaitCallback(parseInt(parts[1]), parts[2]);
    if (waiting.isOk() == false) { addEntry("error", waiting.error()); return; }
    waitingName = name;
    waitingPayload = payload;
    addEntry("command", "command:" + name + " " + parts.slice(3).join("\n"));
    return;
  }
  if (reply.startsWith("attach\n")) { takeRecords(reply.substring(7)); return; }
  if (reply.startsWith("done\n")) { addEntry("command", "command:" + name + " " + reply.substring(5)); return; }
  addEntry("error", "respuesta del plugin no reconocida");
}
