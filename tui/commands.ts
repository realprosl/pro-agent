// Órdenes que empiezan por "/".
import { exit } from "easy-tui/react";
import { addEntry, clearScreen } from "./state";
import { reset, compact, currentPhase } from "./agent";
import { callService, toolNames } from "./registry";

export function runCommand(line: string): void {
  const space: number = line.indexOf(" ");
  const name: string = space < 0 ? line : line.substring(0, space);
  const argument: string = space < 0 ? "" : line.substring(space + 1).trim();
  if (name == "/quit" || name == "/exit") { exit(); return; }
  if (name == "/help") {
    addEntry("info", "/new  /compact  /model [nombre]  /tools  /clear  /quit\nenter envía · alt+enter o \\ al final: otra línea · esc cancela\npgup/pgdn desplazan · ↑/↓ historial · ctrl+o salida completa · ctrl+c sale");
    return;
  }
  if (name == "/tools") { addEntry("info", "herramientas: " + toolNames()); return; }
  if (name == "/model") {
    const model = callService("llm:model", argument);
    addEntry("info", model.isOk() ? "modelo: " + model.value() : model.error());
    return;
  }
  if (currentPhase() != "idle") { addEntry("info", "espera a que termine (o pulsa esc)"); return; }
  if (name == "/new") { reset(); return; }
  if (name == "/clear") { clearScreen(); return; }
  if (name == "/compact") { compact(); return; }
  addEntry("error", "orden desconocida: " + name + " (/help)");
}
