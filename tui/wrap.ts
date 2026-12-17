// Ajuste de línea que conserva la indentación (wrapText de easy-tui junta los
// espacios, y aquí se enseña código). También quita lo que descolocaría la
// pantalla: secuencias ANSI y caracteres de control de ficheros y órdenes.
import { visibleWidth, sliceVisible, stripAnsi } from "easy-tui/lib/ansi";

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
