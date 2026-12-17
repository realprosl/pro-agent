// Un mensaje de la conversación: un componente por cada tipo.
import { theme, Text } from "easy-tui/react";
import { text } from "easy-tui/lib/widgets/text";
import { wrapLines } from "../wrap";
import { Llamada } from "./llamada";

export interface MensajeProps { kind: string; value: string; width: number; expanded: boolean; }

// Las primeras `max` líneas y, si sobran, cuántas quedan.
function Recortado(lines: string[], max: number, expanded: boolean, mark: string): string[] {
  if (expanded || lines.length <= max) return lines;
  const rest: string = mark + numberToString(lines.length - max) + " líneas más (ctrl+o)";
  return [lines.slice(0, max), Text(rest, { color: theme().subtle, italic: true })].flat();
}

function Usuario(value: string, width: number): string[] {
  const t = theme();
  const lines: string[] = wrapLines(value, width - 2).map((line: string, i: number) =>
    text((i == 0 ? "› " : "  ") + line, { color: t.primary, bold: true }));
  return [[""], lines, [""]].flat();
}

// La entrada es "nombre argumentos".
function Herramienta(value: string, width: number, expanded: boolean): string[] {
  const t = theme();
  const space: number = value.indexOf(" ");
  const call: string[] = Llamada(value.substring(0, space), value.substring(space + 1), width - 2);
  const lines: string[] = call.map((line: string, i: number) => (i == 0 ? text("● ", { color: t.accent }) : "  ") + line);
  return Recortado(lines, 12, expanded, "  … ");
}

function Resultado(value: string, width: number, expanded: boolean): string[] {
  const t = theme();
  const lines: string[] = wrapLines(value.trimEnd(), width - 4).map((line: string) => text("  │ " + line, { color: t.subtle }));
  return Recortado(lines, 6, expanded, "  └ ");
}

function Aviso(value: string, width: number, style: string): string[] {
  const t = theme();
  return wrapLines(value, width).map((line: string) =>
    style == "error" ? text(line, { color: t.danger }) : text(line, { color: t.subtle, italic: true }));
}

export function Mensaje(props: MensajeProps): string[] {
  if (props.kind == "user") return Usuario(props.value, props.width);
  if (props.kind == "tool") return Herramienta(props.value, props.width, props.expanded);
  if (props.kind == "result") return Resultado(props.value, props.width, props.expanded);
  if (props.kind == "error") return Aviso("error: " + props.value, props.width, "error");
  if (props.kind == "info") return Aviso(props.value, props.width, "info");
  return wrapLines(props.value, props.width);
}
