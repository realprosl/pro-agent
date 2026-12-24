// Topes para que el agente no se desboque. Servicios:
//
//   hook:tool.check   pregunta al llegar a un tope; lo mismo muchas veces seguidas no se hace
//   hook:tool.done    cuenta lo que se ha hecho de verdad
//
// Opciones, por cada petición de la persona (0: sin tope): limit_commands (100), limit_files (40, ficheros distintos) y
// limit_repeats (3, la misma llamada seguida). Aceptar da otro tanto.
import { parseInt } from "estatic:number";
import { option, parseTranscript } from "../common";
import { field } from "../views";

let maxCommands: number = 100;
let maxFiles: number = 40;
let maxRepeats: number = 3;
let request: string = "";
let commands: number = 0;
let files: string[] = [];
let last: string = "";
let repeats: number = 0;

@dlexport("plugin_info") function info(): string { return "limits\nhook:tool.check:last,hook:tool.done\nhook:tool.check: topes de órdenes, ficheros y repeticiones"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  maxCommands = parseInt(option(options, "limit_commands", "100"));
  maxFiles = parseInt(option(options, "limit_files", "40"));
  maxRepeats = parseInt(option(options, "limit_repeats", "3"));
  return ok("");
}

function changes(tool: string): boolean { return tool == "write" || tool == "edit"; }

function check(tool: string, args: string, said: string): string {
  // Ha dicho algo más: es otra petición.
  if (said != request) { request = said; commands = 0; files = []; last = ""; repeats = 0; }
  if (maxRepeats > 0 && repeats >= maxRepeats && last == tool + "\n" + args) return "deny\nya has hecho exactamente esto " + numberToString(repeats) + " veces seguidas: prueba otra cosa o pregunta a la persona";
  if (tool == "bash" && maxCommands > 0 && commands >= maxCommands) return "ask\nlleva " + numberToString(commands) + " órdenes en esta petición (limit_commands)";
  if (changes(tool) && maxFiles > 0 && files.length >= maxFiles && files.includes(field(args, "path")) == false) return "ask\nha cambiado " + numberToString(files.length) + " ficheros en esta petición (limit_files)";
  return "pass";
}

function count(tool: string, args: string, how: string): void {
  const now: string = tool + "\n" + args;
  repeats = now == last ? repeats + 1 : 1;
  last = now;
  if (how == "denied") return;
  if (tool == "bash") commands = how == "approved" && maxCommands > 0 && commands >= maxCommands ? 1 : commands + 1;
  if (changes(tool)) {
    const path: string = field(args, "path");
    if (files.includes(path)) return;
    files = how == "approved" && maxFiles > 0 && files.length >= maxFiles ? [path] : [...files, path];
  }
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const values: string[] = parsed.value().contents;
  if (values.length < 3) return err<string>("faltan datos");
  if (service == "hook:tool.check") return ok(check(values[0], values[1], values[2]));
  if (service == "hook:tool.done") { count(values[0], values[1], values[2]); return ok("pass"); }
  return err<string>("servicio desconocido: " + service);
}
