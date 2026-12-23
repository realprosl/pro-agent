// Cuántas búsquedas y páginas van. La cuenta está en un fichero (una letra cada una: "+" si se
// dijo que sí a pasar del límite, y "x" las demás) para que los agentes encargados sumen en
// la de quien los encargó: PRO_AGENT_CHILD es el proceso de este.
import process from "estatic:process";
import { spawnSync } from "estatic:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "estatic:fs";

let limit: number = 0;             // 0: sin límite
let asking: boolean = false;
let started: boolean = false;

function folder(): string { return (process.env["HOME"] ?? "") + "/.pro-agent/tmp"; }
function owner(): string { return process.env["PRO_AGENT_CHILD"] ?? ""; }
function file(): string { return folder() + "/cuenta-web-" + (owner().length > 0 ? owner() : numberToString(process.pid)); }

/** Al cargar el plugin. La cuenta empieza de cero salvo en un agente encargado. */
export function setLimit(calls: number): void {
  limit = calls;
  if (started || owner().length > 0) return;
  started = true;
  spawnSync("/bin/sh", ["-c", "rm -f \"$1\"; find \"$2\" -maxdepth 1 -name 'cuenta-web-*' -mtime +7 -delete 2>/dev/null", "sh", file(), folder()]);
}

/** Por qué hay que preguntar antes de otra, o "". */
export function overLimit(): string {
  asking = false;
  if (limit <= 0 || existsSync(file()) == false) return "";
  const saved = readFileSync(file());
  const used: number = saved.isOk() ? saved.value().length : 0;
  const agreed: number = saved.isOk() ? saved.value().split("+").length - 1 : 0;
  if (used < limit * (1 + agreed)) return "";
  asking = true;
  return "ya van " + numberToString(used) + " búsquedas y páginas de internet en esta sesión. Si dices que sí, valen otras " + numberToString(limit) + " (option web_limit)";
}

/** Una más. Si se había preguntado por el límite, es que se ha dicho que sí. */
export function spend(): void {
  mkdirSync(folder(), { recursive: true });
  appendFileSync(file(), asking ? "+" : "x");
  asking = false;
}
