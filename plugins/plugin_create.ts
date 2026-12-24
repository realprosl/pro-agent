// /plugin-create <qué tiene que hacer>: el agente escribe un plugin nuevo, sabiendo cómo se hace. Servicios:
//
//   command:plugin-create   pone el contexto y le pasa el encargo al modelo; con stop, lo quita
//   prompt:plugin-create    el contexto (create/context.ts), solo mientras hay un encargo
//   plugins:plugin-create   los plugins que hay, para no repetirlos
//   hook:tool.done:last     ya está instalado: el contexto sobra
//
// Escribirlo, comprobarlo, preguntar e instalarlo es cosa de la herramienta plugin (tui/proposal.ts).
import { existsSync, readFileSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { option } from "../common";
import { Payload } from "../piece";
import { Known, context } from "../create/context";

const nobody: Known[] = [];
let known: Known[] = nobody;
let installer: boolean = true;  // está la herramienta plugin
let sources: string = "";      // las fuentes de pro-agent; las dice el núcleo
let request: string = "";      // el encargo en marcha, o ""

@dlexport("plugin_info") function info(): string {
  return "plugin-create\ncommand:plugin-create,prompt:plugin-create,plugins:plugin-create,hook:tool.done:last\ncommand:plugin-create: el agente escribe un plugin nuevo; di qué tiene que hacer";
}

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  sources = option(options, "sources", "");
  return ok("");
}

function guideFile(): string { return sources + "/docs/plugins.md"; }

// Lo que impediría instalarlo, o "". Mejor saberlo antes de que el modelo lo escriba.
function missing(): string {
  if (installer == false) return "falta el plugin tool-plugin, que es quien los instala: /plugin on tool-plugin";
  if (spawnSync("/bin/sh", ["-c", "command -v etsc"]).status != 0) return "para compilar el plugin hace falta etsc en el PATH";
  if (existsSync(sources + "/common.ts") == false || existsSync(guideFile()) == false) return "no están las fuentes de pro-agent en " + sources + ": hacen falta para compilar plugins";
  return "";
}

function command(text: string): Result<string> {
  if (text.length == 0) {
    const now: string = request.length == 0 ? "" : "\nEn marcha: " + request;
    return ok("done\nuso: /plugin-create <qué tiene que hacer> · /plugin-create stop" + now);
  }
  if (text == "stop") {
    if (request.length == 0) return ok("done\nNo hay ningún plugin en marcha.");
    request = "";
    return ok("done\nDejado: el agente vuelve a lo suyo.");
  }
  const problem: string = missing();
  if (problem.length > 0) return err<string>(problem);
  request = text;
  return ok("send\nCrea un plugin para pro-agent: " + text);
}

function section(): string {
  if (request.length == 0) return "";
  const guide = readFileSync(guideFile());
  return guide.isOk() ? context(guide.value(), known) : "";
}

// Registros on y off: "nombre\npara qué sirve".
function learn(data: constRef<Payload>): void {
  const read = (row: string, note: string): Known => {
    const eol: number = row.indexOf("\n");
    return { name: row.substring(0, eol), detail: row.substring(eol + 1) + note };
  };
  const on: Known[] = data.all("on").map((row: string): Known => read(row, ""));
  installer = on.some((one: Known): boolean => one.name == "tool-plugin");
  known = [...on, ...data.all("off").map((row: string): Known => read(row, " (quitado)"))];
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "prompt:plugin-create") return ok(section());
  const data: Payload = new Payload(payload);
  if (service == "command:plugin-create") return command(data.text("args").trim());
  if (service == "plugins:plugin-create") { learn(data); return ok(""); }
  if (service == "hook:tool.done") {
    // Lo dice tui/proposal.ts. El núcleo rehace el prompt del sistema al cargarlo.
    if (data.text("tool") == "plugin" && data.text("result").startsWith("instalado y cargado")) request = "";
    return ok("pass");
  }
  return err<string>("servicio desconocido: " + service);
}
