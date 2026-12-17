// Un mensaje de la conversación: un componente por cada tipo.
import { theme, Column, Row, Text } from "easy-tui/react";
import { wrapLines } from "../wrap";
import { Llamada } from "./llamada";

export interface MensajeProps { kind: string; value: string; width: number; expanded: boolean; }

// Las primeras `max` líneas y, si sobran, cuántas quedan.
function Recortado(lines: constRef<string[]>, max: number, expanded: boolean, mark: constRef<string>): string[] {
  if (expanded || lines.length <= max) return lines;
  return Column({},
    lines.slice(0, max),
    Text(mark + numberToString(lines.length - max) + " líneas más (ctrl+o)", { color: theme().subtle, italic: true }));
}

function Usuario(value: constRef<string>, width: number): string[] {
  const t = theme();
  return Column({},
    Text(""),
    ...wrapLines(value, width - 2).map((line: string, i: number) =>
      Text((i == 0 ? "› " : "  ") + line, { color: t.primary, bold: true })),
    Text(""));
}

// La entrada es "nombre argumentos".
function Herramienta(value: constRef<string>, width: number, expanded: boolean): string[] {
  const space: number = value.indexOf(" ");
  return Recortado(
    Row({ gap: 0 },
      Text("● ", { color: theme().accent }),
      Llamada(value.substring(0, space), value.substring(space + 1), width - 2)),
    12, expanded, "  … ");
}

function Resultado(value: constRef<string>, width: number, expanded: boolean): string[] {
  const t = theme();
  return Recortado(
    Column({},
      ...wrapLines(value.trimEnd(), width - 4).map((line: string) => Text("  │ " + line, { color: t.subtle }))),
    6, expanded, "  └ ");
}

function Fallo(value: constRef<string>, width: number): string[] {
  const t = theme();
  return Column({},
    ...wrapLines("error: " + value, width).map((line: string) => Text(line, { color: t.danger })));
}

function Info(value: constRef<string>, width: number): string[] {
  const t = theme();
  return Column({},
    ...wrapLines(value, width).map((line: string) => Text(line, { color: t.subtle, italic: true })));
}

export function Mensaje(props: MensajeProps): string[] {
  if (props.kind == "user") return Usuario(props.value, props.width);
  if (props.kind == "tool") return Herramienta(props.value, props.width, props.expanded);
  if (props.kind == "result") return Resultado(props.value, props.width, props.expanded);
  if (props.kind == "error") return Fallo(props.value, props.width);
  if (props.kind == "info") return Info(props.value, props.width);
  return wrapLines(props.value, props.width);
}
