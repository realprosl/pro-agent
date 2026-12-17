// Las llamadas a herramientas, legibles: la orden como en una terminal y las
// ediciones como un diff. Se usa en la conversación y al pedir permiso, así que
// no puede ocultar nada de lo que se va a ejecutar o escribir.
import { theme } from "easy-tui/react";
import { text } from "easy-tui/lib/widgets/text";
import JSON from "estatic:json";
import { jsonObjectGet, jsonAsString, jsonAsNumber, jsonIsString, jsonIsNumber, jsonIsObject } from "estatic:json";
import { wrapLines } from "./wrap";

// Añade `value` ajustado al ancho; la primera línea lleva `first` y el resto `rest`.
function block(out: ref<string[]>, value: string, first: string, rest: string, kind: string, width: number): void {
  const t = theme();
  const lines: string[] = wrapLines(value, width - first.length);
  for (let i = 0; i < lines.length; i++) {
    const line: string = (i == 0 ? first : rest) + lines[i];
    if (kind == "del") out.push(text(line, { color: t.danger }));
    else if (kind == "add") out.push(text(line, { color: t.success }));
    else if (kind == "title") out.push(text(line, { color: t.accent, bold: true }));
    else out.push(line);
  }
}

function field(root: constRef<JsonValue>, name: string): string {
  const value: JsonValue = jsonObjectGet(root, name);
  return jsonIsString(value) ? jsonAsString(value) : "";
}

// Un salto de línea final no es una línea más.
function chomp(value: string): string { return value.endsWith("\n") ? value.substring(0, value.length - 1) : value; }

export function formatCall(name: string, args: string, width: number): string[] {
  let out: string[] = [];
  const parsed = JSON.parse<JsonValue>(args);
  if (parsed.isOk() == false) { block(out, name + " " + args, "", "  ", "title", width); return out; }
  const root: JsonValue = parsed.value();
  if (jsonIsObject(root) == false) { block(out, name + " " + args, "", "  ", "title", width); return out; }
  const path: string = field(root, "path");
  if (name == "bash" && field(root, "command").length > 0) {
    block(out, chomp(field(root, "command")), "$ ", "  ", "title", width);
    const limit: JsonValue = jsonObjectGet(root, "timeout");
    if (jsonIsNumber(limit)) block(out, "(máximo " + numberToString(jsonAsNumber(limit)) + " s)", "  ", "  ", "plain", width);
  } else if (name == "read" && path.length > 0) {
    let title: string = "read " + path;
    const offset: JsonValue = jsonObjectGet(root, "offset");
    const limit: JsonValue = jsonObjectGet(root, "limit");
    if (jsonIsNumber(offset)) title = title + " desde la línea " + numberToString(jsonAsNumber(offset));
    if (jsonIsNumber(limit)) title = title + " (" + numberToString(jsonAsNumber(limit)) + " líneas)";
    block(out, title, "", "  ", "title", width);
  } else if (name == "write" && path.length > 0) {
    block(out, "write " + path, "", "  ", "title", width);
    for (const line of chomp(field(root, "content")).split("\n")) block(out, line, "+ ", "  ", "add", width);
  } else if (name == "edit" && path.length > 0) {
    block(out, "edit " + path, "", "  ", "title", width);
    for (const line of chomp(field(root, "oldText")).split("\n")) block(out, line, "- ", "  ", "del", width);
    const next: string = field(root, "newText");
    if (next.length > 0) {
      for (const line of chomp(next).split("\n")) block(out, line, "+ ", "  ", "add", width);
    }
  } else {
    block(out, name + " " + args, "", "  ", "title", width);
  }
  return out;
}
