// Lo que comparten las partes de la pantalla.
import { signal } from "easy-tui/tui";

const noLines: string[] = [];

/** Lo escrito en la entrada. */
export const draft = signal<string>("");
/** Las líneas ya escritas de un mensaje de varias. */
export const above = signal<string[]>(noLines);
/** Líneas desplazadas por encima del final de la conversación. */
export const scroll = signal<number>(0);
/** Salida completa de las herramientas. */
export const expanded = signal<boolean>(false);

// Añade texto al final de lo escrito, repartido en líneas si tiene varias.
export function insertText(text: string): void {
  const lines: string[] = (draft.peek() + text.trimEnd()).split("\n");
  above.set([...above.peek(), ...lines.slice(0, -1)]);
  draft.set(lines[lines.length - 1]);
}
