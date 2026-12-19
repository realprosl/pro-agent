// Pinta una respuesta en Markdown (lo lee ../markdown).
import { View, theme, visibleWidth, Column, Text } from "easy-tui/tui";
import { Block, Span, blocks, spans } from "../markdown";
import { wrapLines } from "../wrap";

const reset: string = "\x1b[0m";

function styleOf(kind: string): string {
  if (kind == "bold") return "\x1b[1m";
  if (kind == "italic") return "\x1b[3m";
  return kind == "code" ? "" + theme().accent : "";
}

// Las palabras ya con su estilo, repartidas en líneas de `width` columnas. `base`
// es el estilo de todo el bloque.
function flow(text: string, width: number, base: string): string[] {
  const lines: string[] = [];
  let row: string = "";
  let used: number = 0;
  let gap: boolean = false;       // hay un espacio delante de lo siguiente
  for (const span of spans(text)) {
    const style: string = base + styleOf(span.kind);
    const pieces: string[] = span.text.split(" ");
    for (let i = 0; i < pieces.length; i++) {
      if (i > 0) gap = used > 0;
      if (pieces[i].length == 0) continue;
      // Lo que no cabe ni en una línea entera (una URL) se parte.
      for (const word of visibleWidth(pieces[i]) > width ? wrapLines(pieces[i], width) : [pieces[i]]) {
        const size: number = visibleWidth(word);
        if (used > 0 && used + (gap ? 1 : 0) + size > width) {
          lines.push(row);
          row = "";
          used = 0;
          gap = false;
        }
        row = row + (gap ? " " : "") + (style.length > 0 ? style + word + reset : word);
        used = used + (gap ? 1 : 0) + size;
        gap = false;
      }
    }
  }
  lines.push(row);
  return lines;
}

function Bloque(b: Block, width: number): View {
  const t = theme();
  if (b.kind == "rule") return Text("─".repeat(Math.min(width, 40)), { color: t.subtle });
  if (b.kind == "code") return Text(wrapLines(b.text, width - 2).map((line: string): string => `  ${line}`).join("\n"), { color: t.accent });
  const base: string = b.kind == "title" ? `\x1b[1m${t.primary}` : b.kind == "quote" ? `${t.muted}` : "";
  const indent: number = visibleWidth(b.first);
  const margin: string = b.kind == "quote" ? b.first : " ".repeat(indent);
  return Text(flow(b.text, Math.max(10, width - indent), base)
    .map((line: string, i: number): string => (i == 0 ? b.first : margin) + line).join("\n"));
}

export function Markdown(source: string, width: number): View {
  return Column({}, ...blocks(source).map((b: Block): View => Bloque(b, width)));
}
