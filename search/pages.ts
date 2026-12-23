// Las últimas páginas leídas, enteras: al modelo le llegan a trozos, y puede pedir el siguiente sin volver a descargarla.
import { charStart } from "../common";

const size: number = 26000;        // bytes de cada trozo
const kept: number = 5;
let urls: string[] = [];
let texts: string[] = [];

export function keep(url: string, text: string): void {
  const at: number = urls.indexOf(url);
  if (at >= 0) { urls = urls.filter((u: string, i: number): boolean => i != at); texts = texts.filter((t: string, i: number): boolean => i != at); }
  urls.push(url);
  texts.push(text);
  urls = urls.slice(-kept);
  texts = texts.slice(-kept);
}

/** El trozo que empieza en `offset`, con cómo seguir; "" si la página ya no se tiene. */
export function piece(url: string, offset: number): string {
  const at: number = urls.indexOf(url);
  if (at < 0) return "";
  const text: string = texts[at];
  if (offset >= text.length) return "[la página acaba en " + numberToString(text.length) + "]";
  const from: number = charStart(text, Math.max(0, offset));
  if (text.length - from <= size) return text.substring(from);
  let to: number = charStart(text, from + size);
  // Mejor cortar al final de una línea, si hay alguna cerca.
  const line: number = text.substring(0, to).lastIndexOf("\n");
  if (line > from + size / 2) to = line + 1;
  return text.substring(from, to) + "\n[… faltan " + numberToString(text.length - to) + " bytes. Para seguir: web_fetch con la misma url y offset " + numberToString(to) + "]";
}
