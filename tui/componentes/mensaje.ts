// Un mensaje de la conversación: un componente por cada tipo.
import { View, theme, Column, Row, Text } from "easy-tui/tui";
import { wrapLines } from "../wrap";
import { Entry } from "../state";
import { expanded } from "../ui";
import { Markdown } from "./markdown";
import { Llamada, Registros, Vista } from "./vista";
import { Recortado } from "./dibujo";

export function Mensaje(entry: Entry, width: number): View {
  const value: string = entry.text.get();
  if (entry.kind == "user") return Usuario(value, width);
  if (entry.kind == "tool") return Herramienta(value, width);
  if (entry.kind == "result") return Resultado(value, width);
  if (entry.kind == "attachment") return Text(wrapped(`  ▣ ${value}`, width), { color: theme().accent });
  if (entry.kind == "view") return Registros(value, width);
  if (entry.kind == "review") return Corto(24, "  … ", width, Registros(value, width));
  if (entry.kind == "command") return Orden(value, width);
  if (entry.kind == "error") return Text(wrapped(`error: ${value}`, width), { color: theme().danger });
  if (entry.kind == "info") return Text(wrapped(value, width), { color: theme().muted, italic: true });
  return Markdown(value, width);
}

function wrapped(value: string, width: number): string { return wrapLines(value, width).join("\n"); }

function Usuario(value: string, width: number): View {
  return Column({},
    Text(""),
    Row({ gap: 0 },
      Text("› ", { color: theme().primary, bold: true }),
      Text(wrapped(value, width - 2), { color: theme().primary, bold: true })),
    Text(""));
}

// Con ctrl+o se ve todo.
function Corto(max: number, before: string, width: number, child: View): View {
  if (expanded.get()) return child;
  return Recortado({ width: width, max: max, before: before, after: "líneas más (ctrl+o)", warn: false }, child);
}

// La entrada es "nombre argumentos".
function Herramienta(value: string, width: number): View {
  const space: number = value.indexOf(" ");
  return Corto(12, "  … ", width,
    Row({ gap: 0 },
      Text("● ", { color: theme().accent }),
      Llamada(value.substring(0, space), value.substring(space + 1), width - 2)));
}

// Lo que responde una orden de un plugin: "servicio texto".
function Orden(value: string, width: number): View {
  const space: number = value.indexOf(" ");
  const text: string = value.substring(space + 1);
  return Vista(value.substring(0, space), text, text, width);
}

function Resultado(value: string, width: number): View {
  const lines: string[] = wrapLines(value.trimEnd(), width - 4).map((line: string): string => `  │ ${line}`);
  return Corto(6, "  └ ", width, Text(lines.join("\n"), { color: theme().muted }));
}
