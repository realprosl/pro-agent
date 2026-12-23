// Lo propio del navegador en las vistas de los plugins: clases con su CSS en web/estilo.ts.
import { Style, surface } from "easy-ui/ui";
import { Web } from "easy-ui/lib/html/element";

export function clase(name: string): Style[] { return [new Web({ className: name })]; }
export function enWeb(): boolean { return surface() == "web"; }
