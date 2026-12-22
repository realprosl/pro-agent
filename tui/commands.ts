// Órdenes que empiezan por "/".
import { exit } from "easy-ui/ui";
import { addEntry, clearScreen } from "./state";
import { clearSubagents } from "./subagents";
import { reset, compact, phase } from "./agent";
import { toolNames, commandNames, selectModel } from "./registry";
import { answerProposal } from "./proposal";
import { pluginCommand, hasCommand, runPlugin } from "./plugin_commands";

// Abre la versión web y devuelve su dirección. La pone main.ts.
let openWeb: () => Result<string, string> = (): Result<string, string> => err<string>("no hay versión web");
export function setWeb(open: () => Result<string, string>): void { openWeb = open; }

export function runCommand(line: string): void {
  const space: number = line.indexOf(" ");
  const name: string = space < 0 ? line : line.substring(0, space);
  const argument: string = space < 0 ? "" : line.substring(space + 1).trim();
  if (name == "/quit" || name == "/exit") { exit(); return; }
  if (name == "/help") {
    addEntry("info", "/new  /compact [qué conservar]  /model [nombre]  /tools  /plugin  /web  /clear  /quit" + commandNames().map((c: string): string => "  /" + c).join("") + "\nenter envía · alt+enter o \\ al final: otra línea · esc cancela\n/ enseña las órdenes, y tab completa la marcada\npgup/pgdn desplazan · ↑/↓ historial · ctrl+o salida completa · ctrl+b barra de agentes · ctrl+c sale\nctrl+v pega del portapapeles (imagen o texto) · @ruta adjunta un archivo · ctrl+x quita el último adjunto\nctrl+r dicta");
    return;
  }
  if (name == "/web") {
    const open = openWeb;
    const url = open();
    addEntry(url.isOk() ? "info" : "error", url.isOk() ? `ábrelo en el navegador: ${url.value()}` : url.error());
    return;
  }
  if (name == "/tools") { addEntry("info", `herramientas: ${toolNames()}`); return; }
  // Sin nombre, a elegir.
  if (name == "/model" && argument.length == 0 && phase.peek() == "idle" && hasCommand("models")) { runPlugin("models", ""); return; }
  if (name == "/model") {
    const model = selectModel(argument);
    addEntry(model.isOk() ? "info" : "error", model.isOk() ? `modelo: ${model.value()}` : model.error());
    return;
  }
  // Lo que propone el agente se contesta mientras trabaja.
  if (name == "/plugin" && answerProposal(argument)) return;
  if (phase.peek() != "idle") { addEntry("info", "espera a que termine (o pulsa esc)"); return; }
  if (name == "/new") { reset(); return; }
  if (name == "/clear") { clearScreen(); clearSubagents(); return; }
  if (name == "/compact") { compact(argument); return; }
  if (name == "/plugin") { pluginCommand(argument); return; }
  if (hasCommand(name.substring(1))) { runPlugin(name.substring(1), argument); return; }
  addEntry("error", `orden desconocida: ${name} (/help)`);
}
