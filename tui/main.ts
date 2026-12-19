// pro-agent: agente de programación en la terminal (estilo Pi) sobre easy-tui.
//
//   pro-agent [--config ruta.conf] [--continue] [--yes]
import { mount } from "easy-tui/tui";
import { argument, argumentCount, exitProcess } from "estatic:process";
import process from "estatic:process";
import { spawnSync } from "estatic:child_process";
import { readFileSync, existsSync } from "estatic:fs";
import terminal from "estatic:terminal";
import { App } from "./app";
import { setProject } from "./componentes/estado";
import { loadConfig, basePrompt, allowAll, toolNames, selectModel } from "./registry";
import { openSessions, newSession, resumeSession, addEntry } from "./state";
import { setBasePrompt, refreshSystem } from "./system";
import { checkDeadline } from "./proc";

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
for (let i = 1; i < argumentCount(); i++) {
  const arg: string = argument(i);
  if (arg == "--continue" || arg == "-c") resume = true;
  else if (arg == "--yes") yes = true;
  else if (arg == "--config" && i + 1 < argumentCount()) { i++; configPath = argument(i); }
  else {
    print("uso: pro-agent [--config ruta.conf] [--continue] [--yes]");
    exitProcess(arg == "--help" || arg == "-h" ? 0 : 2);
  }
}
// Por defecto, el tui.conf de pro-agent (junto a build/). Nunca uno de la carpeta
// de trabajo: un .conf carga código nativo.
if (configPath.length == 0) configPath = shell("p=$(command -v \"$1\") && d=$(dirname \"$(realpath \"$p\")\") && echo \"$d/../tui.conf\"", argument(0));
const absolute: string = shell("realpath \"$1\"", configPath);
if (absolute.length == 0) fail("no existe la configuración " + configPath);
const loaded = loadConfig(absolute);
if (loaded.isOk() == false) fail(loaded.error());
selectModel("");
if (yes) allowAll();
if (terminal.isTTY() == false) fail("necesita un terminal interactivo");

const cwd: string = shell("pwd -P", "");
let system: string = basePrompt() + "\nCarpeta de trabajo: " + cwd;
if (existsSync("AGENTS.md")) {
  const notes = readFileSync("AGENTS.md");
  if (notes.isOk()) system = system + "\n\nInstrucciones del proyecto (AGENTS.md):\n" + notes.value();
}
setBasePrompt(system);
system = refreshSystem();
setProject(cwd);
openSessions((process.env["HOME"] ?? ".") + "/.pro-agent/sessions", cwd);
if (resume && resumeSession(system)) addEntry("info", "sesión recuperada");
else newSession(system);
addEntry("info", `pro-agent · herramientas: ${toolNames()} · /help`);

setInterval(() => { checkDeadline(); }, 200);
mount(App);
