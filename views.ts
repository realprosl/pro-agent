// Ayudas para la vista "terminal" de los plugins: registros (common.ts) que el
// núcleo pinta con sus colores. Tipos:
//   title    lo principal            command  una orden ("$ …")
//   add/del  líneas de un diff       plain    texto normal        dim  secundario
import JSON from "estatic:json";
import { jsonObjectGet, jsonAsString, jsonAsNumber, jsonIsString, jsonIsNumber, jsonIsObject, jsonIsBool, jsonAsBool } from "estatic:json";
import { record } from "./common";

export function line(kind: string, text: string): string { return record(kind, text); }

// Un salto de línea final no es una línea más.
export function chomp(value: string): string { return value.endsWith("\n") ? value.substring(0, value.length - 1) : value; }

// Un campo de los argumentos JSON como texto; "" si falta.
export function field(args: string, name: string): string {
  const parsed = JSON.parse<JsonValue>(args);
  if (parsed.isOk() == false) return "";
  const root: JsonValue = parsed.value();
  if (jsonIsObject(root) == false) return "";
  const value: JsonValue = jsonObjectGet(root, name);
  if (jsonIsString(value)) return jsonAsString(value);
  if (jsonIsBool(value)) return jsonAsBool(value) ? "true" : "false";
  return jsonIsNumber(value) ? numberToString(jsonAsNumber(value)) : "";
}

/** Para las vistas en HTML: lo que no es una etiqueta tuya se escapa siempre. */
export function escapeHtml(text: string): string { return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\"", "&quot;"); }
