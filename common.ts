// Utilidades compartidas por los plugins (no forman parte del protocolo).
import { parseInt } from "estatic:number";

// Valor de `clave=valor` en un bloque de opciones (una por línea).
export function option(options: string, key: string, fallback: string): string {
  for (const line of options.split("\n")) {
    if (line.startsWith(key + "=")) return line.substring(key.length + 1);
  }
  return fallback;
}

// Transcripción: registros "<rol> <bytes>\n<contenido>\n" (el contenido puede llevar saltos de línea).
export class Transcript {
  roles: string[];
  contents: string[];
  constructor() { this.roles = []; this.contents = []; }
}

export function parseTranscript(text: string): Result<Transcript> {
  const result: Transcript = new Transcript();
  let pos: number = 0;
  while (pos < text.length) {
    const eol: number = text.indexOf("\n", pos);
    if (eol < 0) return err<Transcript>("transcripción mal formada");
    const header: string = text.substring(pos, eol);
    const space: number = header.indexOf(" ");
    if (space < 0) return err<Transcript>("transcripción mal formada");
    const length: number = parseInt(header.substring(space + 1));
    if (eol + 1 + length > text.length) return err<Transcript>("transcripción mal formada");
    result.roles.push(header.substring(0, space));
    result.contents.push(text.substring(eol + 1, eol + 1 + length));
    pos = eol + 1 + length + 1;
  }
  return ok(result);
}

// Un registro de la transcripción (lo que lee parseTranscript).
export function record(role: string, content: string): string {
  return role + " " + numberToString(content.length) + "\n" + content + "\n";
}

function isContinuation(text: constRef<string>, at: number): boolean {
  const byte: number = text.charCodeAt(at);
  return byte >= 128 && byte < 192;
}

// Primera posición desde `at` donde empieza un carácter: para cortar texto por
// bytes sin partir uno UTF-8.
export function charStart(text: constRef<string>, at: number): number {
  let pos: number = at;
  while (pos < text.length && isContinuation(text, pos)) pos = pos + 1;
  return pos;
}

// Bytes del carácter UTF-8 que empieza en `at`, o 0 si no es válido.
function charLength(text: constRef<string>, at: number): number {
  const first: number = text.charCodeAt(at);
  if (first < 128) return 1;
  let size: number = 0;
  if (first >= 194 && first < 224) size = 2;
  else if (first >= 224 && first < 240) size = 3;
  else if (first >= 240 && first < 245) size = 4;
  if (size == 0 || at + size > text.length) return 0;
  for (let i = 1; i < size; i++) { if (isContinuation(text, at + i) == false) return 0; }
  // Formas demasiado largas, sustitutos UTF-16 y valores fuera de Unicode.
  const second: number = text.charCodeAt(at + 1);
  if (first == 224 && second < 160) return 0;
  if (first == 237 && second >= 160) return 0;
  if (first == 240 && second < 144) return 0;
  if (first == 244 && second >= 144) return 0;
  return size;
}

// `text` con los bytes que no son UTF-8 cambiados por "�". La API rechaza la
// conversación entera si lleva uno solo.
export function cleanUtf8(text: string): string {
  const parts: string[] = [];
  let from: number = 0;
  let pos: number = 0;
  while (pos < text.length) {
    const size: number = charLength(text, pos);
    if (size > 0) { pos = pos + size; continue; }
    parts.push(text.substring(from, pos) + "�");
    pos = pos + 1;
    from = pos;
  }
  if (parts.length == 0) return text;
  parts.push(text.substring(from));
  return parts.join("");
}

// Con los avisos tiene que caber en los 30000 bytes que guarda el núcleo: si no,
// se perdería el principio.
const pageBytes: number = 29000;
const pageLines: number = 2000;

// Un trozo de `text` desde la línea `offset` (desde 1), con `limit` líneas como
// mucho (0: las que quepan), y al final cómo seguir.
export function page(text: string, offset: number, limit: number): string {
  const lines: string[] = text.split("\n");
  const from: number = Math.max(1, offset);
  const count: number = limit < 1 ? pageLines : Math.min(pageLines, limit);
  let out: string = "";
  let i: number = from - 1;
  while (i < lines.length && i < from - 1 + count && out.length + lines[i].length <= pageBytes) {
    out = out + lines[i] + "\n";
    i = i + 1;
  }
  // Una línea que no cabe ni sola se recorta: si no, se pediría siempre el mismo offset.
  if (out.length == 0 && i < lines.length && lines[i].length > pageBytes) {
    out = lines[i].substring(0, charStart(lines[i], pageBytes)) + "\n[línea " + numberToString(i + 1) + " recortada: mide " + numberToString(lines[i].length) + " bytes; usa bash para ver el resto]\n";
    i = i + 1;
  }
  if (i < lines.length) out = out + "[quedan " + numberToString(lines.length - i) + " líneas; sigue con offset " + numberToString(i + 1) + "]";
  return out;
}

/** El número de un texto que solo tiene cifras; -1 si no lo es. */
export function wholeNumber(text: string): number {
  if (text.length == 0 || text.length > 9) return -1;
  let value: number = 0;
  for (let i = 0; i < text.length; i++) {
    const digit: number = text.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) return -1;
    value = value * 10 + digit;
  }
  return value;
}

// `text` como una sola palabra para /bin/sh.
export function shellQuote(text: string): string { return "'" + text.replaceAll("'", "'\\''") + "'"; }
