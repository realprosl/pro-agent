// Las llamadas a herramientas, legibles: la orden como en una terminal y las
// ediciones como un diff. Se usa en la conversación y al pedir permiso, así que
// no puede ocultar nada de lo que se va a ejecutar o escribir.
import { theme, Column, Text } from "easy-tui/react";
import JSON from "estatic:json";
import { jsonObjectGet, jsonAsString, jsonAsNumber, jsonIsString, jsonIsNumber, jsonIsObject } from "estatic:json";
import { wrapLines } from "../wrap";

// Un bloque: `value` ajustado al ancho, con `first` en la primera línea y dos
// espacios en las siguientes.
interface BloqueProps { value: string; first: string; kind: string; width: number; }

function Linea(line: constRef<string>, kind: constRef<string>): string[] {
  const t = theme();
  if (kind == "del") return Text(line, { color: t.danger });
  if (kind == "add") return Text(line, { color: t.success });
  if (kind == "title") return Text(line, { color: t.accent, bold: true });
  return [line];
}

function Bloque(props: BloqueProps): string[] {
  return Column({},
    ...wrapLines(props.value, props.width - Math.max(2, props.first.length)).map((line: string, i: number) =>
      Linea((i == 0 ? props.first : "  ") + line, props.kind)));
}

function Titulo(value: string, width: number): string[] { return Bloque({ value: value, first: "", kind: "title", width: width }); }

// Las líneas de un diff, cada una con su signo.
function Cambios(value: string, sign: string, kind: string, width: number): string[] {
  return Column({},
    ...chomp(value).split("\n").map((line: string) => Bloque({ value: line, first: sign + " ", kind: kind, width: width })));
}

function field(root: constRef<JsonValue>, name: constRef<string>): string {
  const value: JsonValue = jsonObjectGet(root, name);
  return jsonIsString(value) ? jsonAsString(value) : "";
}

// Un salto de línea final no es una línea más.
function chomp(value: constRef<string>): string { return value.endsWith("\n") ? value.substring(0, value.length - 1) : value; }

export function Llamada(name: constRef<string>, args: constRef<string>, width: number): string[] {
  const parsed = JSON.parse<JsonValue>(args);
  if (parsed.isOk() == false) return Titulo(name + " " + args, width);
  const root: JsonValue = parsed.value();
  if (jsonIsObject(root) == false) return Titulo(name + " " + args, width);
  const path: string = field(root, "path");

  if (name == "bash" && field(root, "command").length > 0) {
    const command: string[] = Bloque({ value: chomp(field(root, "command")), first: "$ ", kind: "title", width: width });
    const limit: JsonValue = jsonObjectGet(root, "timeout");
    if (jsonIsNumber(limit) == false) return command;
    const note: string = "(máximo " + numberToString(jsonAsNumber(limit)) + " s)";
    return Column({}, command, Bloque({ value: note, first: "  ", kind: "plain", width: width }));
  }
  if (name == "read" && path.length > 0) {
    let title: string = "read " + path;
    const offset: JsonValue = jsonObjectGet(root, "offset");
    const limit: JsonValue = jsonObjectGet(root, "limit");
    if (jsonIsNumber(offset)) title = title + " desde la línea " + numberToString(jsonAsNumber(offset));
    if (jsonIsNumber(limit)) title = title + " (" + numberToString(jsonAsNumber(limit)) + " líneas)";
    return Titulo(title, width);
  }
  if (name == "write" && path.length > 0) {
    return Column({},
      Titulo("write " + path, width),
      Cambios(field(root, "content"), "+", "add", width));
  }
  if (name == "edit" && path.length > 0) {
    const next: string = field(root, "newText");
    const added: string[] = next.length > 0 ? Cambios(next, "+", "add", width) : [];
    return Column({},
      Titulo("edit " + path, width),
      Cambios(field(root, "oldText"), "-", "del", width),
      added);
  }
  return Titulo(name + " " + args, width);
}
