// Lee el Markdown de las respuestas. Solo lo que usan los modelos en una terminal:
// títulos, listas, citas, separadores, bloques de código, **negrita**, *cursiva*,
// `código` y enlaces. Lo que no encaja (o aún no ha llegado entero) se queda tal cual.
import { clean } from "../tui/wrap";

// kind: text | title | item | quote | code | rule. `first` va delante (viñeta o sangrado).
export interface Block { kind: string; first: string; text: string; }
// kind: text | bold | italic | code
export interface Span { kind: string; text: string; }

function digits(text: string): number {
  let n: number = 0;
  while (n < text.length && text.charCodeAt(n) >= 48 && text.charCodeAt(n) <= 57) n = n + 1;
  return n;
}

function block(line: string): Block {
  const text: string = line.trimStart();
  const margin: string = line.substring(0, line.length - text.length);
  let level: number = 0;
  while (level < text.length && text.charAt(level) == "#") level = level + 1;
  if (level > 0 && level < 7 && text.charAt(level) == " ") return { kind: "title", first: "", text: text.substring(level + 1).trim() };
  if (text == "---" || text == "***" || text == "___") return { kind: "rule", first: "", text: "" };
  if (text.startsWith("> ")) return { kind: "quote", first: margin + "│ ", text: text.substring(2) };
  if (text.startsWith("- ") || text.startsWith("* ") || text.startsWith("+ ")) return { kind: "item", first: margin + "• ", text: text.substring(2).trimStart() };
  const n: number = digits(text);
  if (n > 0 && n < 4 && text.substring(n, n + 2) == ". ") return { kind: "item", first: margin + text.substring(0, n + 2), text: text.substring(n + 2).trimStart() };
  return { kind: "text", first: margin, text: text };
}

export function blocks(source: string): Block[] {
  const out: Block[] = [];
  let fenced: boolean = false;
  for (const raw of source.split("\n")) {
    const line: string = clean(raw);
    if (line.trimStart().startsWith("```")) { fenced = !fenced; continue; }
    out.push(fenced ? { kind: "code", first: "  ", text: line } : block(line));
  }
  return out;
}

// ¿Puede abrir aquí una marca? No en medio de una palabra ni de una cuenta (2*3).
function opens(text: constRef<string>, at: number, size: number): boolean {
  const before: string = at == 0 ? " " : text.charAt(at - 1);
  const after: string = text.charAt(at + size);
  return (before == " " || before == "(" || before == "\"") && after != " " && after.length > 0;
}

export function spans(text: string): Span[] {
  const out: Span[] = [];
  let from: number = 0;
  let pos: number = 0;
  while (pos < text.length) {
    const c: string = text.charAt(pos);
    let mark: string = "";
    if (c == "`") mark = "`";
    else if (c == "*" && text.charAt(pos + 1) == "*") mark = "**";
    else if (c == "*" && opens(text, pos, 1)) mark = "*";
    if (mark.length > 0) {
      const end: number = text.indexOf(mark, pos + mark.length);
      if (end > pos + mark.length) {
        if (pos > from) out.push({ kind: "text", text: text.substring(from, pos) });
        out.push({ kind: mark == "`" ? "code" : mark == "**" ? "bold" : "italic", text: text.substring(pos + mark.length, end) });
        pos = end + mark.length;
        from = pos;
        continue;
      }
      pos = pos + mark.length;
      continue;
    }
    if (c == "[") {
      const middle: number = text.indexOf("](", pos);
      const end: number = middle < 0 ? -1 : text.indexOf(")", middle);
      if (end > 0 && text.substring(pos + 1, middle).includes("[") == false) {
        if (pos > from) out.push({ kind: "text", text: text.substring(from, pos) });
        const label: string = text.substring(pos + 1, middle);
        const url: string = text.substring(middle + 2, end);
        out.push({ kind: "code", text: label == url ? url : label + " (" + url + ")" });
        pos = end + 1;
        from = pos;
        continue;
      }
    }
    pos = pos + 1;
  }
  if (from < text.length) out.push({ kind: "text", text: text.substring(from) });
  return out;
}
