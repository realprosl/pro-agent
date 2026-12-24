// Lo que un plugin pide que haga el núcleo cuando pasa algo (arranca, se pulsa su tecla o
// un proceso suyo dice algo). Son registros:
//
//   start    "<nombre>\\n<carga>": ejecuta su servicio worker:<nombre> en otro proceso
//   run      "<nombre>\\n<orden>": lo mismo con una orden de shell, que no ve las claves
//   stop     "<nombre>": mata ese proceso
//   status   el texto de estado ("" lo quita)
//   insert   texto para la entrada        send   mensaje para el modelo
//   refresh  "<nombre>": vuelve a pintar ese panel suyo (ver panels.ts)
//   open / close  "<nombre>": abre o cierra esa ventana suya
//   on / off  "<nombre>": pone o quita un plugin, y se acuerda
//   listen   start, stop o cancel: graba con el micrófono de quien mira la pantalla; llega a input:audio (tui/listen.ts)
//   command  una orden, con su "/": como si la escribiera la persona
//   notice / error   un aviso
//
// Cada línea que escribe un proceso llega al servicio event:<nombre> como "line\\n<texto>",
// y al acabar, "exit\\n<errores>". La respuesta son más registros.
import { parseTranscript } from "../common";
import { callService, hasService, pluginPathOf, reapplyModel, servicesOf, switchPlugin } from "./registry";
import { startWorker, stopWorker, workerNames } from "./workers";
import { subagentProgram } from "./subagent";
import { addEntry } from "./state";
import { later } from "./later";
import { refreshSystem } from "./system";
import { submitSoon } from "./agent";
import { refreshPanel, syncPanels, showWindow, closeWindow } from "./panels";
import { refreshButtons } from "./buttons";
import { misplaced } from "./layout";
import { insertText, activity } from "./ui";

// Hace una orden. La pone main.ts: commands.ts usa este fichero.
let runOrder: (line: string) => void = (line: string): void => {};
export function setRunner(run: (line: string) => void): void { runOrder = run; }
// Grabar en la pantalla de quien lo pide: tui/listen.ts, que usa este fichero.
let listening: (action: string) => void = (action: string): void => {};
export function setListener(work: (action: string) => void): void { listening = work; }
function order(line: string): void {
  const run = runOrder;
  if (line.startsWith("/")) run(line);
}

// En la vuelta siguiente (por qué, en commands.ts).
export function performSoon(records: string): void { later(() => { perform(records); }); }
export function perform(records: string): void {
  const parsed = parseTranscript(records);
  if (parsed.isOk() == false) return;
  const contents: string[] = parsed.value().contents;
  const kinds: string[] = parsed.value().roles;
  for (let i = 0; i < kinds.length; i++) {
    const kind: string = kinds[i];
    const value: string = contents[i];
    const eol: number = value.indexOf("\n");
    const name: string = eol < 0 ? value : value.substring(0, eol);
    const rest: string = eol < 0 ? "" : value.substring(eol + 1);
    if (kind == "start" && hasService("worker:" + name) == false) { activity.set(""); addEntry("error", "falta el plugin " + name); }
    else if (kind == "start") startWorker(name, [...subagentProgram(), "--worker", pluginPathOf("worker:" + name), "worker:" + name, rest], true, told);
    else if (kind == "run") startWorker(name, ["/bin/sh", "-c", rest], false, told);
    else if (kind == "stop") stopWorker(name);
    else if (kind == "refresh") refreshPanel(name);
    else if (kind == "open") showWindow(name);
    else if (kind == "close") closeWindow(name);
    else if (kind == "on" || kind == "off") turns.push(kind + "\n" + name);
    else if (kind == "listen") listening(value);
    else if (kind == "status") activity.set(value);
    else if (kind == "insert") insertText(value);
    else if (kind == "command") order(value);
    else if (kind == "send") submitSoon(value, []);
    else addEntry(kind == "error" ? "error" : "info", value);
  }
}

/** Pone o quita un plugin en marcha. */
export function turn(name: string, on: boolean): void { changed(switchPlugin(name, on), on ? "puesto" : "quitado"); }

// Los que ha pedido un plugin o un atajo. Se hace después, desde main.ts: puede que se quite a sí mismo.
let turns: string[] = [];
// Con un atajo se ve lo que pasa: no hace falta contarlo.
let silent: string[] = [];
export function toggle(names: string[], on: boolean): void {
  // Lo que aún está por hacer no se pide otra vez.
  for (const name of names.filter((one: string): boolean => silent.includes(one) == false)) {
    turns.push((on ? "on" : "off") + "\n" + name);
    silent.push(name);
  }
}
export function doTurns(): void {
  const now: string[] = turns;
  const quiet: string[] = silent;
  turns = [];
  silent = [];
  for (const one of now) {
    const name: string = one.split("\n")[1];
    const on: boolean = one.startsWith("on\n");
    if (quiet.includes(name)) changed(switchPlugin(name, on), ""); else turn(name, on);
  }
}

function told(name: string, event: string): void { ask("event:" + name, event); }

// Llama a un servicio que responde con registros. Devuelve false si no pidió nada.
export function ask(service: string, payload: string): boolean {
  if (hasService(service) == false) return false;
  const reply = callService(service, payload);
  if (reply.isOk() == false) { addEntry("error", reply.error()); return true; }
  if (reply.value().length == 0) return false;
  performSoon(reply.value());
  return true;
}

// Al arrancar y al cambiar los plugins: para lo que se quedó sin dueño y arranca lo que falte.
export function bootPlugins(names: string[]): void {
  for (const name of workerNames()) { if (hasService("event:" + name) == false) stopWorker(name); }
  for (const name of servicesOf("boot:")) { if (names.length == 0 || names.includes(name)) ask("boot:" + name, ""); }
}

// Se ha puesto, cambiado o quitado un plugin: lo que hay que rehacer, y contarlo.
export function changed(result: Result<string, string>, what: string): void { setTimeout(() => { afterChange(result, what); }, 0); }

function afterChange(result: Result<string, string>, what: string): void {
  if (result.isOk() == false) { addEntry("error", result.error()); return; }
  syncPanels();
  refreshButtons();
  const problem: string = reapplyModel();
  refreshSystem();
  if (what.length > 0) addEntry("info", `${result.value()}: ${what}`);
  if (problem.length > 0) addEntry("error", problem);
  for (const name of misplaced([result.value()])) addEntry("info", `${name} no se ve: no está en la matriz de la configuración (row)`);
  bootPlugins([result.value()]);
}
