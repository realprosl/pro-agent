// Ganchos: servicios "hook:<evento>" con los que un plugin se mete en lo que hace el
// núcleo. Puede haber varios por evento; van en el orden en que se cargaron los plugins
// y cada uno ve lo que dejó el anterior. Responden "pass", "replace\\n<texto>" o, donde se
// puede impedir algo, "deny\\n<motivo>".
//
//   tool.check       registros tool, args y said (lo último que ha escrito la persona), antes de ejecutar. También "allow" (sin
//                    preguntar), "auto" (sin preguntar si hay alguien delante), "pass\\n<por qué se preguntaría>", "confirm\\n<motivo>" (preguntar, salvo que otro lo permita) y "ask\\n<motivo>" (preguntar siempre); replace cambia los args
//   tool.result      registros tool, args y result; replace cambia lo que ve el modelo
//   prompt.system    el prompt del sistema ya montado
//   shell.wrap       registros tool, args, how y command: la orden de shell de una herramienta, justo antes de ejecutarla;
//                    replace la cambia (para meterla en una jaula) y deny la impide. No se vuelve a preguntar
//   output.file      registros tool y path: la salida larga que se ha guardado en un fichero, para que la limpie
//   tool.done        registros tool, args, how y result: ya ha acabado, tal como lo ve el modelo. No puede cambiar nada
//   session.record   registros session (el fichero), role y content: se acaba de guardar en la sesión. No puede cambiar nada
//   session.compact  las instrucciones para resumir; deny impide compactar
//
// `how` dice por qué se ha ejecutado: approved (lo acaba de aceptar la persona), allow (una regla, o no hacía falta
// preguntar), auto (el modo automático) o denied.
//
// Los que vigilan se apuntan como "hook:<evento>:last" y van detrás de los demás. Se les llama igual, "hook:<evento>".
import { parseTranscript, record } from "../common";
import { hookPlugins, callPluginHandle } from "./registry";
import { addEntry } from "./state";
import { rmSync } from "estatic:fs";

// decision: pass | auto | confirm | allow | ask | deny
export interface Verdict { decision: string; reason: string; args: string; }

function rest(reply: string): string {
  const eol: number = reply.indexOf("\n");
  return eol < 0 ? "" : reply.substring(eol + 1);
}

// Gana lo primero de: deny, ask, allow, confirm, auto y pass. Un gancho que falla impide la llamada:
// puede ser el que protege de algo.
// `said` es lo último que ha escrito la persona.
export function checkTool(tool: string, args: string, said: string): Verdict {
  let current: string = args;
  let decision: string = "pass";
  let reason: string = "";
  for (const handle of hookPlugins("tool.check")) {
    const called = callPluginHandle(handle, "hook:tool.check", record("tool", tool) + record("args", current) + record("said", said));
    if (called.isOk() == false) return { decision: "deny", reason: "falló un gancho: " + called.error(), args: current };
    const reply: string = called.value();
    if (reply == "pass") continue;
    if (reply.startsWith("pass\n")) { if (decision == "pass") reason = rest(reply); continue; }
    if (reply.startsWith("confirm\n")) { if (decision == "pass" || decision == "auto") { decision = "confirm"; reason = rest(reply); } continue; }
    if (reply == "auto") { if (decision == "pass") decision = "auto"; continue; }
    if (reply.startsWith("deny")) return { decision: "deny", reason: rest(reply), args: current };
    if (reply.startsWith("ask")) { decision = "ask"; reason = rest(reply); }
    else if (reply == "allow") { if (decision != "ask") decision = "allow"; }
    else if (reply.startsWith("replace\n")) {
      current = rest(reply);
      // Lo permitido era lo de antes.
      if (decision == "allow" || decision == "auto") decision = "pass";
    } else return { decision: "deny", reason: "un gancho respondió algo que no se entiende", args: current };
  }
  return { decision: decision, reason: reason, args: current };
}

// `text` tras pasar por los ganchos del evento. `before` son los registros que lo
// acompañan; con él vacío, la carga es solo el texto. Uno que falla se salta, y se dice.
function transform(event: string, before: string, name: string, text: string): string {
  let current: string = text;
  for (const handle of hookPlugins(event)) {
    const called = callPluginHandle(handle, "hook:" + event, name.length == 0 ? current : before + record(name, current));
    if (called.isOk() == false) { addEntry("error", `gancho ${event}: ${called.error()}`); continue; }
    if (called.value().startsWith("replace\n")) current = rest(called.value());
  }
  return current;
}

// Si falla uno, el modelo no ve el resultado: puede ser el que tapa las claves.
export function filterResult(tool: string, args: string, result: string): string {
  let current: string = result;
  for (const handle of hookPlugins("tool.result")) {
    const called = callPluginHandle(handle, "hook:tool.result", record("tool", tool) + record("args", args) + record("result", current));
    if (called.isOk() == false) return "error: la herramienta ha terminado, pero su resultado no se enseña porque ha fallado un gancho: " + called.error();
    if (called.value().startsWith("replace\n")) current = rest(called.value());
  }
  return current;
}

/** La orden de una herramienta, como hay que ejecutarla, o por qué no se puede. Si falla un gancho, no se ejecuta. */
export function wrapShell(tool: string, args: string, how: string, command: string): Result<string, string> {
  let current: string = command;
  for (const handle of hookPlugins("shell.wrap")) {
    const called = callPluginHandle(handle, "hook:shell.wrap", record("tool", tool) + record("args", args) + record("how", how) + record("command", current));
    if (called.isOk() == false) return err<string>("falló un gancho: " + called.error());
    const reply: string = called.value();
    if (reply == "pass") continue;
    if (reply.startsWith("replace\n")) current = rest(reply);
    else return err<string>(reply.startsWith("deny\n") ? rest(reply) : "un gancho respondió algo que no se entiende");
  }
  return ok(current);
}

/** Deja limpio el fichero de una salida larga. Si no se puede, se borra; devuelve false. */
export function cleanFile(tool: string, path: string): boolean {
  for (const handle of hookPlugins("output.file")) {
    if (callPluginHandle(handle, "hook:output.file", record("tool", tool) + record("path", path)).isOk()) continue;
    rmSync(path);
    return false;
  }
  return true;
}

export function tellDone(tool: string, args: string, how: string, result: string): void {
  for (const handle of hookPlugins("tool.done")) {
    const called = callPluginHandle(handle, "hook:tool.done", record("tool", tool) + record("args", args) + record("how", how) + record("result", result));
    if (called.isOk() == false) addEntry("error", "gancho tool.done: " + called.error());
  }
}
export function filterPrompt(text: string): string { return transform("prompt.system", "", "", text); }

// Las instrucciones para resumir, o por qué no se compacta.
export function checkCompact(instructions: string): Result<string, string> {
  let current: string = instructions;
  for (const handle of hookPlugins("session.compact")) {
    const called = callPluginHandle(handle, "hook:session.compact", current);
    if (called.isOk() == false) { addEntry("error", "gancho session.compact: " + called.error()); continue; }
    if (called.value().startsWith("deny")) return err<string>(rest(called.value()));
    if (called.value().startsWith("replace\n")) current = rest(called.value());
  }
  return ok(current);
}

export function tellSaved(path: string, role: string, content: string): void {
  for (const handle of hookPlugins("session.record")) {
    const called = callPluginHandle(handle, "hook:session.record", record("session", path) + record("role", role) + record("content", content));
    if (called.isOk() == false) addEntry("error", called.error());
  }
}
