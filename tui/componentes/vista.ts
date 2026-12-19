// Pinta la vista "terminal" de un plugin: él dice qué es cada línea y aquí se le
// da color. Si no tiene vista, se enseña el texto tal cual.
import { View, theme, Column, Row, Text } from "easy-tui/tui";
import { parseTranscript } from "../../common";
import { pluginViewOf } from "../registry";
import { wrapLines } from "../wrap";

// `value` ajustado al ancho, con `first` delante de la primera línea y el mismo
// margen en las siguientes.
function Bloque(value: string, first: string, kind: string, width: number): View {
  const t = theme();
  const lines: string = wrapLines(value, width - Math.max(2, first.length)).join("\n");
  if (kind == "command") return Row({ gap: 0 }, Text(first, { color: t.accent, bold: true }), Text(lines, { color: t.accent, bold: true }));
  if (kind == "plain") return Row({ gap: 0 }, Text(first), Text(lines));
  const color = kind == "del" ? t.danger : kind == "add" ? t.success : t.subtle;
  return Row({ gap: 0 }, Text(first, { color: color }), Text(lines, { color: color }));
}

function Titulo(value: string, width: number): View {
  return Text(wrapLines(value, width - 2).join("\n  "), { color: theme().accent, bold: true });
}

// Las líneas de un diff, cada una con su signo.
function Cambios(value: string, sign: string, kind: string, width: number): View {
  return Column({},
    ...value.split("\n").map((line: string): View => Bloque(line, `${sign} `, kind, width)));
}

function Trozo(kind: string, value: string, width: number): View {
  if (kind == "title") return Titulo(value, width);
  if (kind == "command") return Bloque(value, "$ ", kind, width);
  if (kind == "add") return Cambios(value, "+", kind, width);
  if (kind == "del") return Cambios(value, "-", kind, width);
  return Bloque(value, "  ", kind, width);
}

// `plain` es lo que se ve si el plugin no tiene vista para esto.
export function Vista(service: string, payload: string, plain: string, width: number): View {
  const parsed = parseTranscript(pluginViewOf(service, "terminal", payload));
  if (parsed.isOk() == false || parsed.value().roles.length == 0) return Titulo(plain, width);
  const kinds: string[] = parsed.value().roles;
  const values: string[] = parsed.value().contents;
  return Column({}, ...kinds.map((kind: string, i: number): View => Trozo(kind, values[i], width)));
}

// Una llamada a una herramienta.
export function Llamada(name: string, args: string, width: number): View {
  return Vista(`tool:${name}`, args, `${name} ${args}`, width);
}
