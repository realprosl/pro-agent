// pro-agent: agente de programación en la terminal (estilo Pi) sobre easy-tui.
//
//   pro-agent [--config ruta.conf] [--continue] [--yes]
import { mount, setTheme, darkTheme, Theme, Color } from "easy-tui/tui";
import { line } from "../views";
import { argument, argumentCount, exitProcess } from "estatic:process";
import process from "estatic:process";
import { spawnSync } from "estatic:child_process";
import { readFileSync, existsSync } from "estatic:fs";
import terminal from "estatic:terminal";
import { App } from "./app";
import { setProject } from "./ui";
import { loadConfig, basePrompt, allowAll, toolNames, commandNames, startLines, selectModel } from "./registry";
import { openSessions, newSession, resumeSession, resumedUsage, addEntry } from "./state";
import { setBasePrompt, refreshSystem } from "./system";
import { restoreUsage, tickMinute } from "./usage";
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
setProject(cwd, process.env["HOME"] ?? "");
openSessions((process.env["HOME"] ?? ".") + "/.pro-agent/sessions", cwd);
if (resume && resumeSession(system)) {
  restoreUsage(resumedUsage());
  addEntry("info", "sesión recuperada");
}
else newSession(system);
// El inicio: qué se puede hacer desde aquí.
const start: string[] = [`herramientas: ${toolNames()}`, ...startLines(), `órdenes: /help /new /compact /model /plugin ${commandNames().map((c: string): string => "/" + c).join(" ")}`, "enter envía · esc cancela · ctrl+v pega una imagen · @ruta adjunta un archivo · ctrl+c sale"];
addEntry("view", line("title", "pro-agent") + start.map((text: string): string => line("dim", text)).join(""));

setInterval(() => { checkDeadline(); }, 200);
tickMinute();
setInterval(() => { tickMinute(); }, 10000);
// El gris de las pistas y los bordes de easy-tui casi no se lee en un terminal oscuro.
const ours: Theme = darkTheme;
ours.subtle = Color.SLATE_500;
setTheme(ours);
mount(App);
