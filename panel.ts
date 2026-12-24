// Para plugins con panel: pintar un componente de easy-tui con el tamaño que da el core.
// El plugin lleva su propio easy-tui, y pinta en memoria; al core le llegan las líneas.
//
//   @dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
//     if (service == "panel:right:hola") return ok(paintPanel("hola", Hola, payload));
//
// En una ventana (panel:float:…) llegan también las teclas, a lo que tenga el foco. Para hacer
// algo con ellas (cerrarse, enviar un mensaje…), se añaden a la respuesta los registros de
// tui/actions.ts.
//
// El componente lee panelWidth y panelHeight, y sus señales como siempre. Hay una sola raíz:
// un panel por plugin.
import { View, signal, render, flush, sendInput } from "easy-tui/tui";
import { parseInt } from "estatic:number";
import { option, parseTranscript, record } from "./common";
import { line } from "./views";

/** Las columnas que tiene que ocupar. */
export const panelWidth = signal<number>(0);
/** Las líneas que puede ocupar como mucho; lo que sobre se recorta. */
export const panelHeight = signal<number>(0);
let mounted: boolean = false;

function resize(payload: string): void {
  panelWidth.set(parseInt(option(payload, "width", "0")));
  panelHeight.set(parseInt(option(payload, "height", "0")));
}

function paint(app: () => View, payload: string): string[] {
  resize(payload);
  const lines: string[] = mounted ? flush() : render(app);
  mounted = true;
  return lines;
}

export function paintPanel(title: string, app: () => View, payload: string): string {
  const first: string[] = paint(app, payload);
  const at: number = payload.indexOf("\nkey=");
  const lines: string[] = at < 0 ? first : sendInput(payload.substring(at + 5));
  return line("title", title) + line("buffer", lines.join("\n"));
}

// --- La lista del autocompletado (la vista de complete:list) ---

export interface Item { label: string; detail: string; }
const noItems: Item[] = [];
/** Lo que se ofrece y cuál está marcado. */
export const listItems = signal<Item[]>(noItems);
export const listMarked = signal<number>(0);

/** Lee la carga de complete:list. Para una vista en HTML; paintList ya lo hace. */
export function readList(payload: string): void {
  resize(payload);
  const head: number = payload.indexOf("\n\n");
  const parsed = parseTranscript(payload.substring(head + 2));
  listMarked.set(parseInt(option(payload, "marked", "0")));
  listItems.set(parsed.isOk() == false ? noItems : parsed.value().contents.map((one: string): Item => {
    const parts: string[] = one.split("\n");
    return { label: parts[0], detail: parts.slice(1).join(" ") };
  }));
}

/** Pinta `app` para el terminal. `itemAt` dice qué opción ocupa cada línea, o -1 si ninguna: es la que se elige al pulsarla. */
export function paintList(app: () => View, payload: string, itemAt: (row: number) => number): string {
  readList(payload);
  return paint(app, payload).map((text: string, i: number): string => itemAt(i) < 0 ? record("line", text) : record("item", numberToString(itemAt(i)) + "\n" + text)).join("");
}
