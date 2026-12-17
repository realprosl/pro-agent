// Pintado: la conversación, el aviso de confirmación, el estado y el pie.
import { theme, Color } from "easy-tui/react";
import { text } from "easy-tui/lib/widgets/text";
import { fitWidth } from "easy-tui/lib/ansi";
import { entryCount, entryKind, entryText, screenVersion } from "./state";
import { wrapLines } from "./wrap";
import { formatCall } from "./formato";

// Líneas ya ajustadas de cada entrada, para no rehacerlas en cada frame.
let cached: string[][] = [];
let keys: string[] = [];

function paintEntry(kind: string, value: string, width: number, expanded: boolean): string[] {
  const t = theme();
  const out: string[] = [];
  if (kind == "user") {
    out.push("");
    const lines: string[] = wrapLines(value, width - 2);
    for (let i = 0; i < lines.length; i++) out.push(text((i == 0 ? "› " : "  ") + lines[i], { color: t.primary, bold: true }));
    out.push("");
  } else if (kind == "tool") {
    // La entrada es "nombre argumentos".
    const space: number = value.indexOf(" ");
    const lines: string[] = formatCall(value.substring(0, space), value.substring(space + 1), width - 2);
    const shown: number = expanded ? lines.length : Math.min(lines.length, 12);
    for (let i = 0; i < shown; i++) out.push((i == 0 ? text("● ", { color: t.accent }) : "  ") + lines[i]);
    if (shown < lines.length) out.push(text("  … " + numberToString(lines.length - shown) + " líneas más (ctrl+o)", { color: t.subtle, italic: true }));
  } else if (kind == "result") {
    const lines: string[] = wrapLines(value.trimEnd(), width - 4);
    const shown: number = expanded ? lines.length : Math.min(lines.length, 6);
    for (let i = 0; i < shown; i++) out.push(text("  │ " + lines[i], { color: t.subtle }));
    if (shown < lines.length) out.push(text("  └ " + numberToString(lines.length - shown) + " líneas más (ctrl+o)", { color: t.subtle, italic: true }));
  } else if (kind == "error") {
    for (const line of wrapLines("error: " + value, width)) out.push(text(line, { color: t.danger }));
  } else if (kind == "info") {
    for (const line of wrapLines(value, width)) out.push(text(line, { color: t.subtle, italic: true }));
  } else {
    for (const line of wrapLines(value, width)) out.push(line);
  }
  return out;
}

// Las `height` líneas visibles, `scroll` líneas por encima del final.
export function conversation(width: number, height: number, scroll: number, expanded: boolean): string[] {
  const count: number = entryCount();
  if (cached.length > count) { cached = []; keys = []; }
  let need: number = height + scroll;
  const reversed: string[] = [];
  let i: number = count - 1;
  while (i >= 0 && reversed.length < need) {
    const value: string = entryText(i);
    const key: string = numberToString(screenVersion()) + ":" + numberToString(width) + ":" + numberToString(value.length) + ":" + (expanded ? "1" : "0");
    while (cached.length <= i) { const none: string[] = []; cached.push(none); keys.push(""); }
    if (keys[i] != key) {
      cached[i] = paintEntry(entryKind(i), value, width, expanded);
      keys[i] = key;
    }
    for (let j = cached[i].length - 1; j >= 0; j--) reversed.push(cached[i][j]);
    i = i - 1;
  }
  const end: number = Math.max(Math.min(height, reversed.length), Math.min(reversed.length, height + scroll));
  const from: number = Math.max(0, end - height);
  const out: string[] = [];
  for (let j = end - 1; j >= from; j--) out.push(fitWidth(reversed[j], width));
  while (out.length < height) out.push(" ".repeat(width));
  return out;
}

export function confirmation(tool: string, args: string, width: number, rows: number): string[] {
  const t = theme();
  const out: string[] = [fitWidth(text("¿Permitir " + tool + "?", { color: t.warning, bold: true }), width)];
  const lines: string[] = formatCall(tool, args, width - 2);
  for (let i = 0; i < Math.min(lines.length, rows); i++) out.push(fitWidth("  " + lines[i], width));
  if (lines.length > rows) out.push(fitWidth(text("  … " + numberToString(lines.length - rows) + " líneas más (ctrl+o para verlas)", { color: t.warning }), width));
  out.push(fitWidth(text("[y] sí  [a] siempre  [n] no  [esc] cancelar", { color: t.subtle }), width));
  return out;
}
