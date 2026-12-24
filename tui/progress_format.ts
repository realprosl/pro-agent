// Cómo se escribe cada paso de --progress: una línea de JSON, para otro programa, o texto.
import JSON from "estatic:json";
import { jsonEscape, jsonObjectGet, jsonAsString, jsonIsString, jsonIsObject } from "estatic:json";
import { parseTranscript } from "../common";
import { pluginViewOf } from "./registry";

export interface Step { kind: string; text: string; }

export function stepToJson(kind: string, text: string): string {
  if (kind == "agent") return `{"type":"agent","event":${text}}`;
  if (kind == "tool") {
    const space: number = text.indexOf(" ");
    return `{"type":"tool","tool":"${jsonEscape(text.substring(0, space))}","args":"${jsonEscape(text.substring(space + 1))}"}`;
  }
  return `{"type":"${kind == "result" ? "tool_result" : kind}","text":"${jsonEscape(text)}"}`;
}

function field(root: constRef<JsonValue>, name: string): string {
  const value: JsonValue = jsonObjectGet(root, name);
  return jsonIsString(value) ? jsonAsString(value) : "";
}

// Lo contrario de stepToJson. `kind` queda vacío si la línea no es un paso, y es "end" en la
// última, que trae la respuesta (ver headless.ts).
export function stepFromJson(line: string): Step {
  const parsed = JSON.parse<JsonValue>(line);
  if (parsed.isOk() == false) return { kind: "", text: "" };
  const root: JsonValue = parsed.value();
  if (jsonIsObject(root) == false) return { kind: "", text: "" };
  const kind: string = field(root, "type");
  if (kind == "result") return { kind: "end", text: "" };
  if (kind == "tool_result") return { kind: "result", text: field(root, "text") };
  return { kind: kind, text: kind == "tool" ? field(root, "tool") + " " + field(root, "args") : field(root, "text") };
}

// Una llamada como la enseña su plugin, sin colores.
export function callText(text: string): string {
  const space: number = text.indexOf(" ");
  const name: string = text.substring(0, space);
  const args: string = text.substring(space + 1);
  const shown: string = plainRecords(pluginViewOf("tool:" + name, "terminal", args));
  return shown.length == 0 ? text : shown;
}

/** Registros de views.ts como texto. */
export function plainRecords(records: string): string {
  const parsed = parseTranscript(records);
  if (parsed.isOk() == false) return "";
  const kinds: string[] = parsed.value().roles;
  return parsed.value().contents.map((value: string, i: number): string => {
    const sign: string = kinds[i] == "command" ? "$ " : kinds[i] == "add" ? "+ " : kinds[i] == "del" ? "- " : "";
    return value.split("\n").map((line: string): string => sign + line).join("\n");
  }).join("\n");
}

function shortened(text: string, max: number): string[] {
  const lines: string[] = text.trimEnd().split("\n");
  return lines.length <= max + 1 ? lines : [...lines.slice(0, max), `… ${lines.length - max} líneas más`];
}

// Texto que llega a trozos: `before` va al empezar cada línea. `open`: hay una a medias.
function flowing(text: string, before: string, open: boolean): string {
  return text.split("\n").map((part: string, i: number): string => part.length == 0 || (i == 0 && open) ? part : before + part).join("\n");
}

// Un paso que ocupa sus propias líneas.
function stepLines(kind: string, text: string): string[] {
  if (kind == "tool") return shortened(callText(text), 12).map((line: string, i: number): string => (i == 0 ? "● " : "  ") + line);
  if (kind == "result") return shortened(text, 6).map((line: string): string => "  │ " + line);
  return [(kind == "error" ? "error: " : "- ") + text];
}

// Los pasos como texto seguido. Lo que llega a trozos se escribe según llega; lo demás, en
// sus propias líneas. `margin` distingue lo de un agente encargado.
export class ProgressText {
  last: string;
  open: boolean;      // hay una línea a medias
  constructor() { this.last = ""; this.open = false; }

  add(kind: string, text: string, margin: string): string {
    const end: string = margin + kind == this.last ? "" : this.close();
    this.last = margin + kind;
    const clean: string = text.replaceAll(String.fromCharCode(27), "");
    if (clean.length == 0) return end;
    const streamed: boolean = kind == "reasoning" || kind == "text";
    if (streamed == false) return end + stepLines(kind, clean).map((line: string): string => margin + line + "\n").join("");
    const out: string = flowing(clean, kind == "reasoning" ? margin + "~ " : margin, this.open);
    this.open = clean.endsWith("\n") == false;
    return end + out;
  }

  // Termina la línea que esté a medias.
  close(): string {
    const end: string = this.open ? "\n" : "";
    this.open = false;
    return end;
  }
}
