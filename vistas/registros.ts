// Los registros de views.ts, con los que un plugin cuenta qué es cada línea: aquí se les da color.
import { View, theme, Column, Row, Text, Empty } from "easy-ui/ui";
import { parseTranscript } from "../common";
import { plain } from "../tui/wrap";
import { clase } from "./estilos";

// `value` ajustado al sitio, con `first` delante de la primera línea y el mismo
// margen en las siguientes.
function Bloque(value: string, first: string, kind: string): View {
  const t = theme();
  const text: string = plain(value);
  if (kind == "command") return Row({ gap: 0, style: clase("codigo") }, Text(first, { color: t.accent, bold: true }), Text(text, { color: t.accent, bold: true, wrap: true }));
  if (kind == "plain") return Row({ gap: 0, style: clase("codigo") }, Text(first), Text(text, { wrap: true }));
  const color = kind == "del" ? t.danger : kind == "add" ? t.success : t.muted;
  return Row({ gap: 0, style: clase(kind == "dim" ? "dim" : `codigo ${kind}`) }, Text(first, { color: color }), Text(text, { color: color, wrap: true }));
}

function Titulo(value: string): View { return Text(plain(value), { color: theme().accent, bold: true, wrap: true }); }

// Las líneas de un diff, cada una con su signo.
function Cambios(value: string, sign: string, kind: string): View {
  return Column({ style: clase("diff") },
    ...value.split("\n").map((line: string): View => Bloque(line, `${sign} `, kind)));
}

function Trozo(kind: string, value: string): View {
  if (kind == "title") return Titulo(value);
  if (kind == "command") return Bloque(value, "$ ", kind);
  if (kind == "add") return Cambios(value, "+", kind);
  if (kind == "del") return Cambios(value, "-", kind);
  return Bloque(value, "  ", kind);
}

// Registros de views.ts, uno debajo de otro.
export function Registros(records: string): View {
  const parsed = parseTranscript(records);
  if (parsed.isOk() == false) return Empty();
  const values: string[] = parsed.value().contents;
  return Column({}, ...parsed.value().roles.map((kind: string, i: number): View => Trozo(kind, values[i])));
}

// Una llamada o la respuesta de una orden: lo que pinta su plugin (`records`) o, si no tiene vista, `text`.
export function Vista(records: string, text: string): View { return records.length == 0 ? Titulo(text) : Registros(records); }
