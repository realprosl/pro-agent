// Lo que comparten los plugins que contestan a la API (servicios api:<nombre>) y pro-agent-server.
import { jsonEscape } from "estatic:json";
import { parseInt } from "estatic:number";
import { parseTranscript, record } from "../common";

/** Una petición, como llega al plugin: registros method, path, body, next, param ("nombre\nvalor") y cómo está el agente. */
export class Asked {
  kinds: string[] = [];
  values: string[] = [];
  constructor(payload: string) {
    const parsed = parseTranscript(payload);
    if (parsed.isOk()) { this.kinds = parsed.value().roles; this.values = parsed.value().contents; }
  }
  text(kind: string): string { const at: number = this.kinds.indexOf(kind); return at < 0 ? "" : this.values[at]; }
  has(kind: string): boolean { return this.kinds.includes(kind); }
  param(name: string): string {
    for (let i = 0; i < this.kinds.length; i++) { if (this.kinds[i] == "param" && this.values[i].startsWith(name + "\n")) return this.values[i].substring(name.length + 1); }
    return "";
  }
  /** Lo que va detrás de "/api/<nombre>": "/api/tasks/3/events" -> ["3", "events"]. */
  rest(): string[] { return this.text("path").split("/").slice(3).filter((one: string): boolean => one.length > 0); }
}

export function quoted(text: string): string { return "\"" + jsonEscape(text) + "\""; }
/** Un objeto: pares de nombre y valor, este ya en JSON. */
export function object(pairs: string[][]): string { return "{" + pairs.map((p: string[]): string => quoted(p[0]) + ":" + p[1]).join(",") + "}"; }
export function list(items: string[]): string { return "[" + items.join(",") + "]"; }
export function reply(status: number, body: string): string { return record("status", numberToString(status)) + record("body", body.length == 0 ? "" : body + "\n"); }
export function problem(status: number, text: string): string { return reply(status, object([["error", quoted(text)]])); }

/** Entre 1 y `most`; `usual` si no se dice. */
export function limitOf(text: string, usual: number, most: number): number {
  if (text.length == 0) return usual;
  const n: number = parseInt(text);
  return n >= 1 ? Math.min(most, n) : usual;
}
export function isNumber(text: string): boolean { return text.length > 0 && text.length <= 15 && text.split("").every((c: string): boolean => c >= "0" && c <= "9"); }
