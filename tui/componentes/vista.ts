// Pinta la vista "terminal" de un plugin: él dice qué es cada línea y aquí se le
// da color. Si no tiene vista, se enseña el texto tal cual.
import { View, theme, Column, Row, Text, Empty } from "easy-ui/ui";
import { parseTranscript } from "../../common";
import { pluginViewOf } from "../registry";
import { plain } from "../wrap";
import { clase } from "../estilos";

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

// `text` es lo que se ve si el plugin no tiene vista para esto.
export function Vista(service: string, payload: string, text: string): View {
  const records: string = pluginViewOf(service, "terminal", payload);
  return records.length == 0 ? Titulo(text) : Registros(records);
}

// Una llamada a una herramienta.
export function Llamada(name: string, args: string): View {
  return Vista(`tool:${name}`, args, `${name} ${args}`);
}
