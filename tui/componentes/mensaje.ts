// Un mensaje de la conversación: un componente por cada tipo.
import { View, theme, Column, Row, Text } from "easy-ui/ui";
import { plain } from "../wrap";
import { Entry } from "../state";
import { expanded } from "../ui";
import { clase, enWeb } from "../estilos";
import { Markdown } from "./markdown";
import { Llamada, Registros, Vista } from "./vista";
import { Recortado, Margen } from "./dibujo";

export function Mensaje(entry: Entry): View {
  const value: string = entry.text.get();
  if (entry.kind == "user") return Usuario(value);
  if (entry.kind == "tool") return Herramienta(value);
  if (entry.kind == "result") return Resultado(value);
  if (entry.kind == "attachment") return Text(`  ▣ ${plain(value)}`, { color: theme().accent, wrap: true });
  if (entry.kind == "view") return Registros(value);
  if (entry.kind == "review") return Corto(24, "  … ", Registros(value));
  if (entry.kind == "command") return Orden(value);
  if (entry.kind == "error") return Text(`error: ${plain(value)}`, { color: theme().danger, wrap: true, style: clase("aviso") });
  if (entry.kind == "info") return Text(plain(value), { color: theme().muted, italic: true, wrap: true, style: clase("aviso") });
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
function Corto(max: number, before: string, child: View): View {
  if (expanded.get()) return child;
  return Recortado({ max: max, before: before, after: "líneas más (ctrl+o)", warn: false }, child);
}

// La entrada es "nombre argumentos".
function Herramienta(value: string): View {
  const space: number = value.indexOf(" ");
  return Corto(12, "  … ",
    Row({ gap: 0, style: clase("herramienta") },
      Text("● ", { color: theme().accent }),
      Llamada(value.substring(0, space), value.substring(space + 1))));
}

// Lo que responde una orden de un plugin: "servicio texto".
function Orden(value: string): View {
  const space: number = value.indexOf(" ");
  const text: string = value.substring(space + 1);
  return Vista(value.substring(0, space), text, text);
}

function Resultado(value: string): View {
  return Corto(6, "  └ ", Margen("  │ ", Text(plain(value.trimEnd()), { color: theme().muted, wrap: true, style: clase("codigo") })));
}
