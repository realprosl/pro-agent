// Algo que elegir de una lista. La pide un plugin desde una orden suya ("choose", ver
// plugin_commands.ts) y cada opción es otra orden.
import { signal } from "easy-tui/tui";
import { parseTranscript } from "../common";

export interface Option { label: string; command: string; detail: string; }

const nothing: Option[] = [];
export const choiceTitle = signal<string>("");
/** Vacía si no hay nada que elegir. */
export const options = signal<Option[]>(nothing);
export const position = signal<number>(0);

// `text` es el título y, debajo, registros option ("etiqueta\norden\ndetalle"). Empieza en
// la que se llame `current`.
export function openChoice(text: string, current: string): void {
  const eol: number = text.indexOf("\n");
  const parsed = parseTranscript(text.substring(eol + 1));
  if (parsed.isOk() == false) return;
  const list: Option[] = parsed.value().contents.map((one: string): Option => {
    const parts: string[] = one.split("\n");
    return { label: parts[0], command: parts[1], detail: parts.slice(2).join(" ") };
  });
  choiceTitle.set(text.substring(0, eol));
  position.set(Math.max(0, list.findIndex((o: Option): boolean => o.label == current)));
  options.set(list);
}

// Devuelve false si no había nada abierto.
export function closeChoice(): boolean {
  if (options.peek().length == 0) return false;
  options.set(nothing);
  return true;
}

export function moveChoice(delta: number): void {
  const count: number = options.peek().length;
  if (count > 0) position.set((position.peek() + delta + count) % count);
}

// Cierra la lista y devuelve la orden elegida.
export function takeChoice(): string {
  const command: string = options.peek()[position.peek()].command;
  closeChoice();
  return command;
}
