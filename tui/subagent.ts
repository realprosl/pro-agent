// Un agente encargado: otro pro-agent en modo -p, con su propio contexto. Nadie puede
// darle permisos, así que solo hace lo que no los necesita.
import JSON from "estatic:json";
import { jsonObjectGet, jsonAsString, jsonAsNumber, jsonIsString, jsonIsNumber, jsonIsObject } from "estatic:json";
import { modelName } from "./registry";
import { addSpent } from "./usage";

let program: string = "";
let config: string = "";
export function setSelf(path: string, configPath: string): void { program = path; config = configPath; }

// El propio pro-agent con su configuración.
export function subagentProgram(): string[] { return [program, "--config", config]; }

// Para ejecutarlo con env; la petición va por la entrada.
export function subagentArgs(): string[] {
  return ["PRO_AGENT_CHILD=1", program, "--config", config, "--model", modelName.peek(), "--no-session", "--json", "-p", "-"];
}

function text(root: constRef<JsonValue>, name: string): string {
  const value: JsonValue = jsonObjectGet(root, name);
  return jsonIsString(value) ? jsonAsString(value) : "";
}
function amount(root: constRef<JsonValue>, name: string): number {
  const value: JsonValue = jsonObjectGet(root, name);
  return jsonIsNumber(value) ? jsonAsNumber(value) : 0;
}

// Su respuesta, a partir de lo que escribió; suma lo que gastó.
export function subagentResult(output: string): string {
  const parsed = JSON.parse<JsonValue>(output.trim());
  if (parsed.isOk() == false) return "error: el agente no terminó bien\n" + output;
  const root: JsonValue = parsed.value();
  if (jsonIsObject(root) == false) return "error: el agente no terminó bien\n" + output;
  addSpent(amount(root, "input_tokens"), amount(root, "output_tokens"));
  const failure: string = text(root, "error");
  const result: string = text(root, "result");
  return failure.length > 0 ? "error: " + failure + (result.length > 0 ? "\n" + result : "") : result;
}
