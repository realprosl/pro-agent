// Las órdenes que empiezan por "/". Todas son de los plugins (servicios "command:<nombre>").
import { addEntry } from "./state";
import { phase } from "./agent";
import { answerProposal } from "./proposal";
import { hasCommand, runPlugin } from "./plugin_commands";

// Las que no estorban a lo que esté en marcha.
const anytime: string[] = ["help", "web", "tools", "model", "quit"];

export function runCommand(line: string): void {
  const space: number = line.indexOf(" ");
  const typed: string = space < 0 ? line.substring(1) : line.substring(1, space);
  const name: string = typed == "exit" ? "quit" : typed;
  const argument: string = space < 0 ? "" : line.substring(space + 1).trim();
  // Lo que propone el agente se contesta mientras trabaja.
  if (name == "plugin" && answerProposal(argument)) return;
  if (hasCommand(name) == false) { addEntry("error", `orden desconocida: /${name} (/help)`); return; }
  if (phase.peek() != "idle" && anytime.includes(name) == false) { addEntry("info", "espera a que termine (o pulsa esc)"); return; }
  runPlugin(name, argument);
}
