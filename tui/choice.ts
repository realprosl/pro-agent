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
  offerChoice(text.substring(0, eol), list, current, "");
}

let onCancel: string = "";

// `cancel` es la orden que se ejecuta al cerrarla sin elegir ("" ninguna).
export function offerChoice(title: string, list: Option[], current: string, cancel: string): void {
  onCancel = cancel;
  choiceTitle.set(title);
  position.set(Math.max(0, list.findIndex((o: Option): boolean => o.label == current)));
  options.set(list);
}

export function choosing(): boolean { return options.peek().length > 0; }

// Cierra la lista sin elegir y devuelve la orden que toca ("" ninguna).
export function cancelChoice(): string {
  options.set(nothing);
  return onCancel;
}

export function moveChoice(delta: number): void {
  const count: number = options.peek().length;
  if (count > 0) position.set((position.peek() + delta + count) % count);
}

// Cierra la lista y devuelve la orden elegida.
export function takeChoice(): string {
  const command: string = options.peek()[position.peek()].command;
  options.set(nothing);
  return command;
}
