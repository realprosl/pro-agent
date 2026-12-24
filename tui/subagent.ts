// Un agente encargado: otro pro-agent en modo -p, con su propio contexto. Nadie puede
// darle permisos, así que solo hace lo que no los necesita. Va contando lo que hace
// (--progress) y aquí se ve según llega.
import process from "estatic:process";
import JSON from "estatic:json";
import { jsonObjectGet, jsonAsString, jsonAsNumber, jsonIsString, jsonIsNumber } from "estatic:json";
import { shellQuote } from "../common";
import { chosenModels } from "./registry";
import { addSpent } from "./usage";
import { addSubagent, logSubagent, closeSubagent } from "./subagents";
import { report } from "./progress";
import { Step, ProgressText, stepFromJson } from "./progress_format";

let program: string = "";
let config: string = "";
export function setSelf(path: string, configPath: string): void { program = path; config = configPath; }

// El propio pro-agent con su configuración.
export function subagentProgram(): string[] { return [program, "--config", config]; }

/** Para las órdenes de un plugin: con `eval "$PRO_AGENT_WORKER" worker:<nombre> '<carga>'` ejecutan un servicio
    suyo en otro proceso, con su entrada y su salida. `path` es su librería. */
export function workerVariable(path: string): string {
  return "PRO_AGENT_WORKER=" + [...subagentProgram(), "--worker", path].map((part: string): string => shellQuote(part)).join(" ");
}

// Para ejecutarlo con env; la petición va por la entrada.
export function subagentArgs(): string[] {
  const models: string[] = chosenModels().flatMap((name: string): string[] => ["--model", name]);
  return ["PRO_AGENT_CHILD=" + (process.env["PRO_AGENT_CHILD"] ?? numberToString(process.pid)), program, "--config", config, ...models, "--no-session", "--json", "--progress", "-p", "-"];
}

function text(root: constRef<JsonValue>, name: string): string {
  const value: JsonValue = jsonObjectGet(root, name);
  return jsonIsString(value) ? jsonAsString(value) : "";
}
function amount(root: constRef<JsonValue>, name: string): number {
  const value: JsonValue = jsonObjectGet(root, name);
  return jsonIsNumber(value) ? jsonAsNumber(value) : 0;
}

let pending: string = "";      // la línea que aún no ha llegado entera
let last: string = "";         // su última línea: la respuesta
let shown: ProgressText = new ProgressText();

export function beginSubagent(prompt: string): void {
  pending = "";
  last = "";
  shown = new ProgressText();
  addSubagent(prompt.trim().split("\n")[0]);
}

function readLine(line: string): void {
  const step: Step = stepFromJson(line);
  if (step.kind.length == 0) return;
  if (step.kind == "end") { last = line; return; }
  report("agent", line);
  logSubagent(shown.add(step.kind, step.text, ""), step.kind == "tool");
}

export function readSubagent(chunk: string): void {
  const lines: string[] = (pending + chunk).split("\n");
  pending = lines[lines.length - 1];
  for (const line of lines.slice(0, -1)) readLine(line);
}

export function endSubagent(errors: string, timedOut: boolean): string {
  const result: string = timedOut ? "error: el agente superó el tiempo máximo" : conclusion(errors);
  closeSubagent(result.startsWith("error: ") ? "failed" : "done");
  return result;
}

// Su respuesta, a partir de lo último que escribió; suma lo que gastó.
function conclusion(errors: string): string {
  if (last.length == 0) return "error: el agente no terminó bien\n" + errors;
  const parsed = JSON.parse<JsonValue>(last);
  if (parsed.isOk() == false) return "error: el agente no terminó bien\n" + errors;
  const root: JsonValue = parsed.value();
  addSpent(amount(root, "input_tokens"), amount(root, "output_tokens"));
  const failure: string = text(root, "error");
  const result: string = text(root, "result");
  return failure.length > 0 ? "error: " + failure + (result.length > 0 ? "\n" + result : "") : result;
}
