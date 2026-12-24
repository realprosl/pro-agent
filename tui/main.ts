// pro-agent: agente de programación en la terminal (estilo Pi) sobre easy-tui.
//
//   pro-agent [--config ruta.conf] [--continue] [--yes]
//   pro-agent --web [--port n]                        en el navegador, sin terminal
//   pro-agent --serve [--host h] [--domain d]         para usarlo desde otros equipos
//   pro-agent --connect https://mi.servidor          la pantalla de ese, en este terminal
//   … | pro-agent | …                               sin conversación ni entrada (ver line_mode.ts)
//   pro-agent -p "petición" [--json] [--progress]     responde y sale (ver headless.ts)
import { mount, setTheme, darkTheme, Theme, Color } from "easy-ui/tui";
import { parseInt } from "estatic:number";
import { argument, argumentCount, exitProcess } from "estatic:process";
import process from "estatic:process";
import { spawnSync } from "estatic:child_process";
import { readFileSync, existsSync } from "estatic:fs";
import { dirname } from "estatic:path";
import terminal from "estatic:terminal";
import { App } from "./app";
import { startBehind, startServer, startWeb } from "../web/server";
import { tellState } from "../web/api";
import { hostProblem, serverKey } from "../web/access";
import { closeOrphans, fact } from "./pieces";
import { startLines as readLines, tickLines } from "./line_mode";
import { become, restart } from "./restart";
import { setProject } from "./ui";
import { resumeCallback, setServing, setWeb } from "./plugin_commands";
import { bootPlugins, doTurns, setListener, setRunner } from "./actions";
import { checkListening, listenThere } from "./listen";
import { runCommand } from "./commands";
import { loadLayout, misplaced } from "./layout";
import { loadShortcuts } from "./shortcuts";
import { syncPanels } from "./panels";
import { refreshButtons } from "./buttons";
import { loadConfig, runWorker, basePrompt, allowAll, toolNames, commandNames, startLines, selectModel, callService, hasService, loadInstalled, pluginModels, hasModel, pluginCatalog, switchPlugin, pluginViewOf, chosenModels, pluginNames, hasHook } from "./registry";
import { phase, setUnattended, takeProposal } from "./agent";
import { propose } from "./proposal";
import { setSelf } from "./subagent";
import { cleanOutputs } from "./output";
import { tellSaved } from "./hooks";
import { runHeadless } from "./headless";
import { openSessions, sessionPath, stopSaving, onSaved, newSession, resumeSession, resumedUsage, addEntry } from "./state";
import { setBasePrompt, refreshSystem } from "./system";
import { restoreUsage, tickMinute } from "./usage";
import { cancelProcess, checkDeadline, shareGroup } from "./proc";
import { stopWorkers } from "./workers";
import { tickTask } from "./task";

function fail(message: string): void {
  printError("pro-agent: " + message);
  exitProcess(1);
}

function shell(command: string, value: string): string {
  const r = spawnSync("/bin/sh", ["-c", command, "sh", value]);
  return r.status == 0 ? r.stdout.trim() : "";
}

let configPath: string = process.env["PRO_AGENT_CONF"] ?? "";
let resume: boolean = false;
let yes: boolean = false;
let prompt: string = "";
let headless: boolean = false;
let asJson: boolean = false;
let progress: boolean = false;
let models: string[] = [];
let listModels: boolean = false;
let rules: string = "";
let worker: string[] = [];
let web: boolean = false;
let port: number = 0;
let serving: boolean = false;
let hub: boolean = false;
let host: string = "127.0.0.1";
let domain: string = "";
let remote: string = "";
let showKey: boolean = false;
let freshKey: boolean = false;
let webOpen: boolean = false;
let listPlugins: boolean = false;
let switched: string[] = [];
const usage: string = `uso: pro-agent [opciones]
       pro-agent -p "petición" [opciones]     responde y sale; con "-" la lee de la entrada

  -c, --continue        sigue la última sesión de esta carpeta
  --model nombre        otro modelo: uno guardado (/models) o el nombre que le da el proveedor
  --models              enseña los guardados y sale
  --plugins             enseña los plugins, puestos y quitados, y sale
  --on nombre           vuelve a poner un plugin quitado, y sale
  --off nombre          quita un plugin, y sale
  --allow regla         permite sin preguntar, p. ej. --allow 'bash(npm test:*)'
  --yes                 no pregunta nada
  --web                 en el navegador en vez de en el terminal (desde él, /web)
  --port n              en qué puerto (4747, o el siguiente que esté libre)
  --serve               para usarlo desde otros equipos, por la web o con --connect; pide una clave
  --host dirección      con --serve, dónde escucha (127.0.0.1)
  --domain nombre       con --serve, el nombre con el que se llega desde fuera, por HTTPS
  --server-key          enseña la clave de --serve y sale; --new-server-key la cambia y echa a todos
  --connect dirección   usa en este terminal el pro-agent de un servidor
  --json                con -p, la respuesta en JSON (result, error y tokens)
  --progress            con -p, enseña también lo que va haciendo (razonamiento, herramientas
                        y resultados); con --json, un objeto por línea y el último es la respuesta
  --no-session          no guarda la sesión
  --config ruta.conf`;
for (let i = 1; i < argumentCount(); i++) {
  const arg: string = argument(i);
  if (arg == "--continue" || arg == "-c") resume = true;
  else if (arg == "--yes") yes = true;
  else if (arg == "--json") asJson = true;
  else if (arg == "--web") web = true;
  else if (arg == "--serve") { web = true; serving = true; }
  else if (arg == "--hub") { web = true; serving = true; hub = true; }   // interno: lo lanza pro-agent-server
  else if (arg == "--host" && i + 1 < argumentCount()) { i++; host = argument(i); }
  else if (arg == "--domain" && i + 1 < argumentCount()) { i++; domain = argument(i); }
  else if (arg == "--connect" && i + 1 < argumentCount()) { i++; remote = argument(i); }
  else if (arg == "--server-key") showKey = true;
  else if (arg == "--new-server-key") { showKey = true; freshKey = true; }
  else if (arg == "--port" && i + 1 < argumentCount()) { i++; port = parseInt(argument(i)); }
  else if (arg == "--progress") progress = true;
  else if (arg == "--no-session") stopSaving();
  else if ((arg == "-p" || arg == "--print") && i + 1 < argumentCount()) { i++; headless = true; prompt = argument(i); }
  else if (arg == "--worker" && i + 3 < argumentCount()) { worker = [argument(i + 1), argument(i + 2), argument(i + 3)]; i = i + 3; }   // interno: ver actions.ts
  else if (arg == "--model" && i + 1 < argumentCount()) { i++; models.push(argument(i)); }
  else if (arg == "--models") listModels = true;
  else if (arg == "--plugins") listPlugins = true;
  else if ((arg == "--on" || arg == "--off") && i + 1 < argumentCount()) { i++; switched = [arg, argument(i)]; }
  else if (arg == "--allow" && i + 1 < argumentCount()) { i++; rules = rules + "allow=" + argument(i) + "\n"; }
  else if (arg == "--config" && i + 1 < argumentCount()) { i++; configPath = argument(i); }
  else {
    print(usage);
    exitProcess(arg == "--help" || arg == "-h" ? 0 : 2);
  }
}
if (remote.length > 0) {
  // Es otro programa, que está junto a este.
  become(shell("echo \"$(dirname \"$(readlink /proc/$PPID/exe 2>/dev/null || realpath \"$(command -v \"$1\")\")\")/pro-agent-connect\"", argument(0)), "pro-agent-connect\n" + remote);
  fail("falta build/pro-agent-connect: ./build.sh connect/main.ts");
}
if (showKey) {
  const key: string = serverKey(freshKey);
  if (key.length == 0) fail("no se puede guardar la clave en ~/.pro-agent/keys");
  print(key);
  if (freshKey) printError("Reinicia el servidor para que valga.");
  exitProcess(0);
}
if (serving) {
  if (domain.includes("/") || domain.includes(" ")) fail("--domain es solo el nombre, p. ej. agente.ejemplo.com");
  const why: string = hostProblem(host);
  if (why.length > 0) fail(why);
}
// Por defecto, el tui.conf de pro-agent (junto a build/). Nunca uno de la carpeta
// de trabajo: un .conf carga código nativo.
if (configPath.length == 0) configPath = shell("p=$(command -v \"$1\") && d=$(dirname \"$(realpath \"$p\")\") && echo \"$d/../tui.conf\"", argument(0));
const absolute: string = shell("realpath \"$1\"", configPath);
if (absolute.length == 0) fail("no existe la configuración " + configPath);
if (worker.length > 0) {
  const done = runWorker(absolute, rules, worker[0], worker[1], worker[2]);
  if (done.isOk() == false) fail(done.error());
  exitProcess(0);
}
// Los plugins saben si hay alguien delante y dónde están las fuentes de pro-agent (build/ va dentro).
if (headless) rules = rules + "headless=1\n";
if (web) rules = rules + "served=1\n";
const program: string = shell("readlink /proc/$PPID/exe 2>/dev/null || realpath \"$(command -v \"$1\")\"", argument(0));
rules = rules + "sources=" + dirname(dirname(program)) + "\n";
const loaded = loadConfig(absolute, rules);
if (loaded.isOk() == false) fail(loaded.error());
const broken: string = loadInstalled().join("\n");
if (headless && broken.length > 0) printError("pro-agent: " + broken);
// Aunque no quede ni la entrada, desde aquí se puede volver a poner cualquiera.
if (switched.length > 0) {
  const done = switchPlugin(switched[1], switched[0] == "--on");
  if (done.isOk() == false) fail(done.error());
  print(done.value() + (switched[0] == "--on" ? ": puesto" : ": quitado"));
  exitProcess(0);
}
if (listPlugins) {
  print(pluginCatalog().map((row: string): string => (row.startsWith("on\t") ? "[✓] " : "[ ] ") + row.split("\t").slice(1).join("  ")).join("\n"));
  exitProcess(0);
}
if (listModels) {
  const list = callService("model:list", "");
  if (list.isOk() == false) fail(list.error());
  print([list.value(), ...pluginModels()].join("\n").replaceAll("\t", "  "));
  exitProcess(0);
}
selectModel("");
let modelProblem: string = "";
if (models.length == 0 && hasService("model:default")) {
  const first = callService("model:default", "");
  if (first.isOk() && first.value().length > 0) {
    const done = selectModel(first.value());
    // Con pantalla se avisa y se sigue con el de la configuración.
    if (done.isOk() == false) { modelProblem = done.error(); selectModel("base"); }
  }
}
for (let i = 0; i < models.length; i++) {
  const name: string = "" + models[i];
  const done = selectModel(name);
  if (done.isOk() == false) fail(done.error());
}
if (hasModel() == false) {
  modelProblem = "ningún plugin ofrece un modelo en streaming (llm:request y llm:event)";
  selectModel("base");
}
if (headless && modelProblem.length > 0) fail(modelProblem);
if (yes) { allowAll(); setUnattended(); }
// Sin nada que enseñe la conversación ni donde escribir, se habla por la entrada y la salida.
function hasScreen(): boolean { return hasService("view:message") || hasService("view:input"); }
const lines: boolean = headless == false && web == false && hasScreen() == false;
if (headless == false && web == false && lines == false && terminal.isTTY() == false) fail("necesita un terminal interactivo (o --web, o -p \"petición\")");
setSelf(program, absolute);
cleanOutputs();

const cwd: string = shell("pwd -P", "");
let system: string = basePrompt() + "\nCarpeta de trabajo: " + cwd;
if (existsSync("AGENTS.md")) {
  const notes = readFileSync("AGENTS.md");
  if (notes.isOk()) system = system + "\n\nInstrucciones del proyecto (AGENTS.md):\n" + notes.value();
}
setBasePrompt(system);
system = refreshSystem();
setRunner(runCommand);
setListener(listenThere);
setProject(cwd, process.env["HOME"] ?? "");
onSaved(tellSaved);
openSessions((process.env["HOME"] ?? ".") + "/.pro-agent/sessions", cwd);
if (resume && resumeSession(system)) {
  restoreUsage(resumedUsage());
  addEntry("info", "sesión recuperada");
}
else newSession(system);
// El inicio: qué se puede hacer desde aquí.
const start: string = pluginViewOf("view:start", "terminal", toolNames().split(", ").map((name: string): string => fact("tool", name)).join("")
  + startLines().map((text: string): string => fact("start", text)).join("") + commandNames().map((name: string): string => fact("command", name)).join(""));
if (start.length > 0) addEntry("view", start);
if (modelProblem.length > 0) addEntry("error", modelProblem);
if (broken.length > 0) addEntry("error", broken);
if (hasService("tool:bash") && hasHook("tool.check") == false && hasHook("shell.wrap") == false) addEntry("info", "sin permissions ni sandbox: nadie mira lo que ejecuta bash, y tiene todos tus permisos");
if (headless == false && lines == false) {
  for (const bad of loadShortcuts()) addEntry("error", bad);
  const wrong: string = loadLayout();
  if (wrong.length > 0) addEntry("error", wrong);
  const unseen: string[] = misplaced(pluginNames());
  if (unseen.length > 0) addEntry("info", `no se ${unseen.length == 1 ? "ve" : "ven"} ${unseen.join(", ")}: no ${unseen.length == 1 ? "está" : "están"} en la matriz de la configuración (row)`);
}

// Detrás de pro-agent-server (server/children.ts): la clave llega por la entrada, y cuando se cierra se acaba.
let keyLine: string = "";
let toldState: string = "";
function tell(text: string): void { terminal.write(text + "\n"); terminal.flush(); }
function serveBehind(): void {
  process.stdin.on("data", (chunk: string) => {
    if (keyLine.endsWith("\n")) return;
    keyLine = keyLine + chunk;
    if (keyLine.endsWith("\n") == false) return;
    const at = startBehind(keyLine.trim());
    if (at.isOk() == false) { fail(at.error()); return; }
    tell("ready " + numberToString(at.value()));
    setInterval(() => {
      if (phase.peek() == toldState) return;
      toldState = phase.peek();
      tell("state " + toldState);
    }, 100);
  });
  process.stdin.on("end", () => { cancelProcess(); stopWorkers(); setTimeout(() => { exitProcess(0); }, 100); });
}

setInterval(() => { checkDeadline(); tickTask(); }, 200);
tickMinute();
setInterval(() => { tickMinute(); }, 10000);
if (headless) runHeadless(prompt, asJson, progress);
else {
  // El gris de las pistas y los bordes de easy-tui casi no se lee en un terminal oscuro.
  const ours: Theme = darkTheme;
  ours.subtle = Color.SLATE_500;
  setTheme(ours);
  const all: string[] = [];
  syncPanels();
  refreshButtons();
  bootPlugins(all);
  setInterval(() => {
    const proposal: string = takeProposal();
    if (proposal.length > 0) propose(proposal);
    resumeCallback();
    checkListening();
    tellState();
    doTurns();
    if (lines) tickLines(); else closeOrphans();
    // Se ha quitado lo último que se veía, o se ha vuelto a poner.
    if (web == false && phase.peek() == "idle" && lines == hasScreen() && webOpen == false && (lines == false || terminal.isTTY())) restart(program, sessionPath().length > 0, chosenModels());
  }, 50);
  if (hub) { setServing(); serveBehind(); }
  else if (serving) {
    setServing();
    const key: string = serverKey(false);
    if (key.length == 0) fail("no se puede guardar la clave en ~/.pro-agent/keys");
    const url = startServer(host, port, domain, key);
    if (url.isOk() == false) fail(url.error());
    // La clave no sale aquí: lo que escribe un servicio se queda en el registro del sistema.
    print("pro-agent está en " + url.value() + "\nPor la web, o con pro-agent --connect " + url.value() + "\nLa clave para entrar la enseña pro-agent --server-key. Quien la tenga puede ejecutar órdenes en este equipo.");
  } else if (web) {
    const url = startWeb(port);
    if (url.isOk() == false) fail(url.error());
    print("pro-agent está en " + url.value() + "\nctrl+c lo cierra. Quien tenga esa dirección puede ejecutar órdenes en este equipo.");
  } else if (lines) {
    shareGroup();
    readLines();
    setWeb((): Result<string, string> => { webOpen = true; return startWeb(port); });
  } else {
    setWeb((): Result<string, string> => { webOpen = true; return startWeb(port); });
    mount(App);
  }
}
