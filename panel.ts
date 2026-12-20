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
import { option } from "./common";
import { line } from "./views";

/** Las columnas que tiene que ocupar. */
export const panelWidth = signal<number>(0);
/** Las líneas que puede ocupar como mucho; lo que sobre se recorta. */
export const panelHeight = signal<number>(0);
let mounted: boolean = false;

export function paintPanel(title: string, app: () => View, payload: string): string {
  panelWidth.set(parseInt(option(payload, "width", "0")));
  panelHeight.set(parseInt(option(payload, "height", "0")));
  const first: string[] = mounted ? flush() : render(app);
  mounted = true;
  const at: number = payload.indexOf("\nkey=");
  const lines: string[] = at < 0 ? first : sendInput(payload.substring(at + 5));
  return line("title", title) + line("buffer", lines.join("\n"));
}
