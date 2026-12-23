// Un mensaje de la conversación: un componente por cada tipo.
import { View, theme, Column, Row, Text } from "easy-ui/ui";
import { plain } from "../tui/wrap";
import { clase, enWeb } from "./estilos";
import { Markdown } from "./markdown";
import { Registros, Vista } from "./registros";
import { Recortado, Margen } from "./dibujo";

/** `records` es lo que enseña el plugin de esa herramienta u orden ("" si nada); `all`, si se ve entero. */
export function Mensaje(kind: string, value: string, records: string, all: boolean): View {
  if (kind == "user") return Usuario(value);
  if (kind == "tool") return Corto(all, 12, "  … ", Herramienta(Vista(records, value)));
  if (kind == "result") return Corto(all, 6, "  └ ", Resultado(value));
  if (kind == "attachment") return Text(`  ▣ ${plain(value)}`, { color: theme().accent, wrap: true });
  if (kind == "view") return Registros(value);
  if (kind == "review") return Corto(all, 24, "  … ", Registros(value));
  // "servicio texto"
  if (kind == "command") return Vista(records, value.substring(value.indexOf(" ") + 1));
  if (kind == "error") return Text(`error: ${plain(value)}`, { color: theme().danger, wrap: true, style: clase("aviso") });
  if (kind == "info") return Text(plain(value), { color: theme().muted, italic: true, wrap: true, style: clase("aviso") });
  return Markdown(value);
}

function Usuario(value: string): View {
  if (enWeb()) return Column({ style: clase("usuario") }, Text(plain(value), { wrap: true }));
  return Column({},
    Text(""),
    Row({ gap: 0 },
      Text("› ", { color: theme().primary, bold: true }),
      Text(plain(value), { color: theme().primary, bold: true, wrap: true })),
    Text(""));
}

// Con ctrl+o se ve todo.
function Corto(all: boolean, max: number, before: string, child: View): View {
  return all ? child : Recortado({ max: max, before: before, after: "líneas más (ctrl+o)", warn: false }, child);
}

function Herramienta(call: View): View {
  return Row({ gap: 0, style: clase("herramienta") }, Text("● ", { color: theme().accent }), call);
}

function Resultado(value: string): View {
  return Margen("  │ ", Text(plain(value.trimEnd()), { color: theme().muted, wrap: true, style: clase("codigo") }));
}
