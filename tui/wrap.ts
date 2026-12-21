// Ajuste de línea que conserva la indentación (wrapText de easy-tui junta los
// espacios, y aquí se enseña código). También quita lo que descolocaría la
// pantalla: secuencias ANSI y caracteres de control de ficheros y órdenes.
import { visibleWidth, sliceVisible, stripAnsi } from "easy-ui/lib/ansi";

export function clean(line: string): string {
  let text: string = stripAnsi(line).replaceAll("\t", "    ");
  let out: string = "";
  let run: number = 0;
  for (let i = 0; i < text.length; i++) {
    const c: number = text.charCodeAt(i);
    if (c < 32 || c == 127) {
      out = out + text.substring(run, i);
      run = i + 1;
    }
  }
  return out + text.substring(run);
}

/** Varias líneas sin lo que descolocaría la pantalla. Las ajusta quien las pinta. */
export function plain(value: string): string { return value.split("\n").map(clean).join("\n"); }

export function wrapLines(value: string, width: number): string[] {
  const out: string[] = [];
  if (width <= 0) return out;
  for (const raw of value.split("\n")) {
    let line: string = clean(raw);
    let w: number = visibleWidth(line);
    while (w > width) {
      let part: string = sliceVisible(line, 0, width);
      const space: number = part.lastIndexOf(" ");
      if (space > part.length / 2) part = part.substring(0, space + 1);
      const used: number = visibleWidth(part);
      if (used <= 0) break;
      out.push(part);
      line = sliceVisible(line, used, w);
      w = visibleWidth(line);
    }
    out.push(line);
  }
  return out;
}

// Las líneas que ha pintado un plugin: se conservan los colores ("ESC[…m") y se quita lo
// demás, que podría mover el cursor o cambiar el terminal.
export function cleanBuffer(text: string): string {
  let out: string = "";
  let i: number = 0;
  while (i < text.length) {
    const c: number = text.charCodeAt(i);
    if (c == 27) {
      let end: number = i + 1;
      if (text.substring(end, end + 1) == "[") {
        end = end + 1;
        while (end < text.length && (text.charCodeAt(end) < 64 || text.charCodeAt(end) > 126)) end = end + 1;
        if (text.substring(end, end + 1) == "m") out = out + text.substring(i, end + 1);
        end = end + 1;
      }
      i = end;
      continue;
    }
    // Los controles C1 en UTF-8 (C2 80 a C2 9F) hacen lo mismo que ESC.
    if (c == 194 && i + 1 < text.length && text.charCodeAt(i + 1) < 160) { i = i + 2; continue; }
    let end: number = i + 1;
    if (c == 10 || (c >= 32 && c != 127)) {
      while (end < text.length && text.charCodeAt(end) >= 32 && text.charCodeAt(end) != 127 && text.charCodeAt(end) != 194) end = end + 1;
      out = out + text.substring(i, end);
    }
    i = end;
  }
  return out;
}
