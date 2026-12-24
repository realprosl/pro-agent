// Para plugins que son una parte de la pantalla: la conversación, la entrada, la pregunta de un
// permiso… El núcleo solo les da sitio y los datos; sin plugin, esa parte no existe.
//
//   @dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
//     const data: Payload = new Payload(payload);
//     return ok(draw(surface, () => Reloj(data.text("folder"))));
//
// Qué servicios hay, qué datos reciben y qué registros devuelven está en docs/plugins.md.
import { View, Theme, Color, render, setTheme, darkTheme } from "easy-ui/tui";
import { renderHtml } from "easy-ui/lib/html/render";
import { parseInt } from "estatic:number";
import { parseTranscript, record } from "./common";

/** Lo que manda el núcleo: registros con su nombre. */
export class Payload {
  names: string[];
  values: string[];
  constructor(payload: string) {
    const parsed = parseTranscript(payload);
    this.names = parsed.isOk() ? parsed.value().roles : [];
    this.values = parsed.isOk() ? parsed.value().contents : [];
  }
  has(name: string): boolean { return this.names.includes(name); }
  /** El último con ese nombre, o "". */
  text(name: string): string {
    const at: number = this.names.lastIndexOf(name);
    return at < 0 ? "" : this.values[at];
  }
  count(name: string): number {
    const at: number = this.names.lastIndexOf(name);
    const value: string = at < 0 ? "" : this.values[at];
    return value.length == 0 ? 0 : parseInt(value);
  }
  flag(name: string): boolean {
    const at: number = this.names.lastIndexOf(name);
    return at >= 0 && this.values[at] == "1";
  }
  all(name: string): string[] {
    const out: string[] = [];
    for (let i = 0; i < this.names.length; i++) { if (this.names[i] == name) out.push(this.values[i]); }
    return out;
  }
}

let themed: boolean = false;

/** Los mismos colores que el núcleo. draw ya lo hace. */
export function useAgentTheme(): void {
  if (themed) return;
  themed = true;
  // El gris de las pistas y los bordes de easy-ui casi no se lee en un terminal oscuro.
  const ours: Theme = darkTheme;
  ours.subtle = Color.SLATE_500;
  setTheme(ours);
}

/** El HTML de un componente. Sin las marcas <ui-c>: sus números chocarían con los de la página. */
export function drawHtml(app: () => View): string {
  useAgentTheme();
  return renderHtml(app).split("<ui-c id=\"").map((part: string, i: number): string => i == 0 ? part : part.substring(part.indexOf(">") + 1)).join("").replaceAll("</ui-c>", "");
}

/** Dibuja un componente de una vez: sus líneas, o su HTML. "" si no ocupa nada. */
export function draw(surface: string, app: () => View): string {
  if (surface == "html") {
    const html: string = drawHtml(app);
    return html.length == 0 ? "" : record("line", html);
  }
  if (surface != "terminal") return "";
  useAgentTheme();
  const lines: string[] = render(app);
  return lines.length == 0 ? "" : record("line", lines.join("\n"));
}

/** Un recuadro del navegador con otros registros dentro. `look` son sus clases. */
export function box(look: string, title: string, footer: string, records: string): string { return record("box", look + "\n" + title + "\n" + footer + "\n" + records); }
/** Unos al lado de otros. */
export function row(records: string): string { return record("row", records); }
/** Un botón: al pulsarlo llega el registro press con su número. variant: success, danger, neutral… */
export function button(at: number, variant: string, label: string): string { return record("button", numberToString(at) + "\n" + variant + "\n" + label); }
