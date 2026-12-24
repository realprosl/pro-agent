// Lo que comparten las partes de la pantalla.
import { signal } from "easy-ui/ui";

const noLines: string[] = [];

/** Lo escrito en la entrada. */
export const draft = signal<string>("");
/** Las líneas ya escritas de un mensaje de varias. */
export const above = signal<string[]>(noLines);
/** Líneas desplazadas por encima del final de la conversación. */
export const scroll = signal<number>(0);
/** Lo que está haciendo un plugin por su cuenta ("" si nada). */
export const activity = signal<string>("");
/** Salida completa de las herramientas. */
export const expanded = signal<boolean>(false);

/** Los terminales que hay: el de este equipo y los que se conectan desde otros. */
export const terminals = signal<number>(0);
/** Si además de la web hay algún terminal. Suscribe a quien lo lee. */
export function hasTerminal(): boolean { return terminals.get() > 0; }

/** La carpeta de trabajo, como se enseña ("~/proyectos/tienda"). */
let project: string = "";
export function setProject(path: string, home: string): void {
  project = path == home ? "~" : home.length > 1 && path.startsWith(home + "/") ? "~" + path.substring(home.length) : path;
}
export function projectPath(): string { return project; }

// Añade texto al final de lo escrito, repartido en líneas si tiene varias.
export function insertText(text: string): void {
  const lines: string[] = (draft.peek() + text.trimEnd()).split("\n");
  above.set([...above.peek(), ...lines.slice(0, -1)]);
  draft.set(lines[lines.length - 1]);
}
