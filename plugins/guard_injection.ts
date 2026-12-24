// Lo que viene de fuera puede llevar órdenes escondidas. Servicios:
//
//   hook:tool.result   pone entre marcas lo que llega de internet o de un agente encargado, y avisa si intenta mandar
//   hook:tool.check    después de leer algo así, pregunta por lo delicado aunque lo permita una regla
//   command:injection  /injection: si se ha leído algo de fuera; /injection clear, volver a fiarse
//
// Opciones: untrusted_tools (web_search,web_fetch,agent) y injection_mode: risky (por lo delicado) o strict (por cada
// orden y cada cambio). Reduce el riesgo; no lo quita.
import process from "estatic:process";
import { option, parseTranscript } from "../common";
import { field } from "../views";
import { realPath } from "../paths";
import { riskOf } from "../permissions/risk";
import { carriesData, fenced, orderIn, runsLater } from "../guard/outside";

let root: string = ".";
let sources: string[] = [];
let strict: boolean = false;
let from: string[] = [];      // de dónde ha llegado lo de fuera

@dlexport("plugin_info") function info(): string { return "guard-injection\nhook:tool.result:last,hook:tool.check:last,command:injection\ncommand:injection: si se ha leído algo de fuera que pueda llevar órdenes"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  root = realPath(option(options, "tool_root", "."));
  sources = option(options, "untrusted_tools", "web_search,web_fetch,agent").split(",").map((name: string): string => name.trim());
  const mode: string = option(options, "injection_mode", "risky");
  if (mode != "risky" && mode != "strict") return err<string>("injection_mode es risky o strict");
  strict = mode == "strict";
  return ok("");
}

function risk(args: string): string { return riskOf(field(args, "command"), root, process.env["HOME"] ?? ""); }
function isOutside(tool: string, args: string): boolean { return sources.includes(tool) || (tool == "bash" && risk(args).endsWith("usa la red")); }
function remember(what: string): void { if (from.includes(what) == false) from.push(what); }

function doubt(tool: string, args: string): string {
  if (tool == "bash") {
    const why: string = risk(args);
    return why.length > 0 ? why : strict ? "es una orden" : "";
  }
  if (tool == "write" || tool == "edit") return runsLater(field(args, "path")) ? "cambia algo que se ejecuta después" : strict ? "cambia un fichero" : "";
  return tool == "web_fetch" && carriesData(field(args, "url")) ? "la dirección es muy larga y podría llevarse datos" : "";
}

function check(tool: string, args: string, said: string): string {
  if (said.includes("[WhatsApp de ")) remember("whatsapp");
  if (from.length == 0) return "pass";
  const why: string = doubt(tool, args);
  return why.length == 0 ? "pass" : "ask\n" + why + ", y antes se ha leído algo de fuera (" + from.join(", ") + "). ¿Lo has pedido tú?";
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const values: string[] = parsed.value().contents;
  if (service == "command:injection") {
    if (values[0].trim() == "clear") { from = []; return ok("done\nSe olvida lo leído de fuera hasta ahora."); }
    return ok("done\n" + (from.length == 0 ? "No se ha leído nada de fuera." : "Se ha leído algo de fuera (" + from.join(", ") + "): se pregunta por " + (strict ? "cada orden y cada cambio" : "lo delicado, aunque lo permita una regla") + ". /injection clear para volver a fiarse."));
  }
  if (values.length < 3) return err<string>("faltan datos");
  if (service == "hook:tool.check") return ok(check(values[0], values[1], values[2]));
  if (service == "hook:tool.result") {
    if (isOutside(values[0], values[1]) == false || values[2].startsWith("no permitido") || values[2].startsWith("el usuario no ha")) return ok("pass");
    remember(values[0]);
    if (orderIn(values[2]).length > 0) remember("con órdenes dentro");
    return ok("replace\n" + fenced(values[2]));
  }
  return err<string>("servicio desconocido: " + service);
}
