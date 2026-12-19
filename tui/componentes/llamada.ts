// Las llamadas a herramientas, legibles: la orden como en una terminal y las
// ediciones como un diff. Se usa en la conversación y al pedir permiso, así que
// no puede ocultar nada de lo que se va a ejecutar o escribir.
import { View, theme, Column, Row, Text, Empty } from "easy-tui/tui";
import JSON from "estatic:json";
import { jsonObjectGet, jsonAsString, jsonAsNumber, jsonIsString, jsonIsNumber, jsonIsObject } from "estatic:json";
import { wrapLines } from "../wrap";

// `value` ajustado al ancho, con `first` delante de la primera línea y el mismo
// margen en las siguientes.
function Bloque(value: string, first: string, kind: string, width: number): View {
  const t = theme();
  const lines: string = wrapLines(value, width - Math.max(2, first.length)).join("\n");
  if (kind == "title") return Row({ gap: 0 }, Text(first, { color: t.accent, bold: true }), Text(lines, { color: t.accent, bold: true }));
  if (kind == "plain") return Row({ gap: 0 }, Text(first), Text(lines));
  const color = kind == "del" ? t.danger : t.success;
  return Row({ gap: 0 }, Text(first, { color: color }), Text(lines, { color: color }));
}

function Titulo(value: string, width: number): View {
  return Text(wrapLines(value, width - 2).join("\n  "), { color: theme().accent, bold: true });
}

// Las líneas de un diff, cada una con su signo.
function Cambios(value: string, sign: string, kind: string, width: number): View {
  return Column({},
    ...chomp(value).split("\n").map((line: string): View => Bloque(line, `${sign} `, kind, width)));
}

function field(root: constRef<JsonValue>, name: constRef<string>): string {
  const value: JsonValue = jsonObjectGet(root, name);
  return jsonIsString(value) ? jsonAsString(value) : "";
}

// Un salto de línea final no es una línea más.
function chomp(value: constRef<string>): string { return value.endsWith("\n") ? value.substring(0, value.length - 1) : value; }

export function Llamada(name: string, args: string, width: number): View {
  const parsed = JSON.parse<JsonValue>(args);
  if (parsed.isOk() == false) return Titulo(`${name} ${args}`, width);
  const root: JsonValue = parsed.value();
  if (jsonIsObject(root) == false) return Titulo(`${name} ${args}`, width);
  const path: string = field(root, "path");

  if (name == "bash" && field(root, "command").length > 0) {
    const command = Bloque(chomp(field(root, "command")), "$ ", "title", width);
    const limit: JsonValue = jsonObjectGet(root, "timeout");
    if (jsonIsNumber(limit) == false) return command;
    return Column({}, command, Bloque(`(máximo ${jsonAsNumber(limit)} s)`, "  ", "plain", width));
  }
  if (name == "read" && path.length > 0) {
    let title: string = `read ${path}`;
    const offset: JsonValue = jsonObjectGet(root, "offset");
    const limit: JsonValue = jsonObjectGet(root, "limit");
    if (jsonIsNumber(offset)) title = `${title} desde la línea ${jsonAsNumber(offset)}`;
    if (jsonIsNumber(limit)) title = `${title} (${jsonAsNumber(limit)} líneas)`;
    return Titulo(title, width);
  }
  if (name == "write" && path.length > 0) {
    return Column({},
      Titulo(`write ${path}`, width),
      Cambios(field(root, "content"), "+", "add", width));
  }
  if (name == "edit" && path.length > 0) {
    const next: string = field(root, "newText");
    return Column({},
      Titulo(`edit ${path}`, width),
      Cambios(field(root, "oldText"), "-", "del", width),
      next.length > 0 ? Cambios(next, "+", "add", width) : Empty());
  }
  return Titulo(`${name} ${args}`, width);
}
