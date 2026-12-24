// Lo propio de cada pantalla. La web usa las clases (su CSS está en web/estilo.ts) y el
// terminal, los suyos; cada renderizador se salta los demás.
import { Style, surface } from "easy-ui/ui";
import { Web } from "easy-ui/html";

export function clase(name: string): Style[] { return [new Web({ className: name })]; }
/** Una clase y CSS suelto. */
export function celda(name: string, css: string): Style[] { return [new Web({ className: name, css: css })]; }
export const conversacion: Style[] = [new Web({ className: "conversacion", follow: true })];

export function enWeb(): boolean { return surface() == "web"; }
