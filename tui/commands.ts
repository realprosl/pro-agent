// Las órdenes que empiezan por "/". Todas son de los plugins (servicios "command:<nombre>").
import { Root, activeRoot, enterRoot } from "easy-ui/lib/core/component";
import { addEntry } from "./state";
import { phase } from "./agent";
import { answerProposal } from "./proposal";
import { hasCommand, runPlugin } from "./plugin_commands";

// Las que no estorban a lo que esté en marcha.
const anytime: string[] = ["help", "web", "tools", "model", "quit"];

// etsc comprueba cada llamada repasando todo lo que hay debajo, una vez por cada sitio que la hace. Lo que lleva a medio
// programa (órdenes, mensajes, plugins) se deja para la vuelta siguiente: así se repasa una sola vez y compila en mucho menos.
/** Hace una orden, en la vuelta siguiente. */
export function runCommand(line: string): void {
  // Desde la pantalla que la pide: /quit cierra esa, no la de otro ni el servidor.
  const screen: rc<Root> = activeRoot();
  setTimeout(() => {
    const before: rc<Root> = enterRoot(screen);
    execute(line);
    enterRoot(before);
  }, 0);
}

function execute(line: string): void {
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
