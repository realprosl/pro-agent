// Lo que comparten las partes de la pantalla.
import { signal } from "easy-tui/tui";

/** Lo escrito en la entrada. */
export const draft = signal<string>("");
/** Líneas desplazadas por encima del final de la conversación. */
export const scroll = signal<number>(0);
/** Salida completa de las herramientas. */
export const expanded = signal<boolean>(false);
