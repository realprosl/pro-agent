// Agente básico donde TODO lo sustituible es un plugin dinámico (.so/.dylib):
// el modelo (servicio "llm"), cada herramienta ("tool:<nombre>") y el registro
// de la sesión ("session:append"). El núcleo solo carga plugins, registra los
// servicios que ofrecen y ejecuta el bucle  modelo -> herramienta -> modelo.
//
//   etsc build examples/agent/agent.ts --binary agent
//   ./agent examples/agent/mock.conf "¿qué hora es?"
//
// Configuración (una orden por línea; # comenta):
//   plugin <ruta>            carga un plugin (relativa a la carpeta del .conf)
//   option <clave> <valor>   opción para TODOS los plugins (configure) y para el núcleo
// Opciones del núcleo: max_steps (por defecto 8), system (mensaje de sistema).
//
// Protocolo con los plugins (texto):
//   llm        recibe la transcripción (registros "<rol> <bytes>\n<contenido>\n")
//              y responde "text\n<contenido>" o "tool\n<herramienta>\n<argumento>"
//   tool:<n>   recibe el argumento y devuelve el resultado
//   session:append  recibe "<rol>\n<contenido>" (opcional)

import { argument, argumentCount, exitProcess } from "estatic:process";
import { readFileSync } from "estatic:fs";
import { dirname, join, isAbsolute } from "estatic:path";
import { parseInt, toString } from "estatic:number";
import { loadPlugin, pluginName, pluginProvides, pluginDescribe, configurePlugin, callPlugin } from "./lib/plugin/plugin";

function fail(message: string): void {
  printError("agent: " + message);
  exitProcess(1);
}

function record(role: string, content: string): string {
  return role + " " + toString(content.length) + "\n" + content + "\n";
}

// Primer handle que ofrece `service`, o -1.
function findService(names: string[], handles: number[], service: string): number {
  for (let i = 0; i < names.length; i++) {
    if (names[i] == service) return handles[i];
  }
  return -1;
}

if (argumentCount() < 3) {
  fail("uso: agent <config.conf> \"<petición>\"");
}
const configPath: string = argument(1);
const request: string = argument(2);

const configText = readFileSync(configPath);
if (configText.isOk() == false) {
  fail("no se puede leer " + configPath + ": " + configText.error().message);
}

// 1. Leer la configuración.
const baseDir: string = dirname(configPath);
const pluginPaths: string[] = [];
let options: string = "";
let maxSteps: number = 8;
let systemText: string = "Eres un asistente breve y útil.";
for (const rawLine of configText.value().split("\n")) {
  const line: string = rawLine.trim();
  if (line.length == 0 || line.startsWith("#")) continue;
  const space: number = line.indexOf(" ");
  const command: string = space < 0 ? line : line.substring(0, space);
  const rest: string = space < 0 ? "" : line.substring(space + 1).trim();
  if (command == "plugin") {
    pluginPaths.push(isAbsolute(rest) ? rest : join(baseDir, rest));
  } else if (command == "option") {
    const split: number = rest.indexOf(" ");
    const key: string = split < 0 ? rest : rest.substring(0, split);
    const value: string = split < 0 ? "" : rest.substring(split + 1).trim();
    if (key == "max_steps") maxSteps = parseInt(value);
    else if (key == "system") systemText = value;
    options = options + key + "=" + value + "\n";
  } else {
    fail("orden desconocida en " + configPath + ": " + command);
  }
}

// 2. Cargar los plugins, configurarlos y registrar sus servicios.
const serviceNames: string[] = [];
const serviceHandles: number[] = [];
let toolHelp: string = "";
for (const path of pluginPaths) {
  const loaded = loadPlugin(path);
  if (loaded.isOk() == false) {
    fail(loaded.error());
  }
  const handle: number = loaded.value();
  const configured = configurePlugin(handle, options);
  if (configured.isOk() == false) {
    fail(configured.error());
  }
  for (const service of pluginProvides(handle).split(",")) {
    const name: string = service.trim();
    if (name.length == 0) continue;
    if (findService(serviceNames, serviceHandles, name) >= 0) {
      fail("el servicio " + name + " lo ofrecen dos plugins (" + pluginName(handle) + " y otro)");
    }
    serviceNames.push(name);
    serviceHandles.push(handle);
  }
  if (pluginProvides(handle).includes("tool:")) {
    toolHelp = toolHelp + pluginDescribe(handle) + "\n";
  }
}

const llm: number = findService(serviceNames, serviceHandles, "llm");
if (llm < 0) {
  fail("ningún plugin ofrece el servicio llm");
}
const session: number = findService(serviceNames, serviceHandles, "session:append");

function remember(role: string, content: string): void {
  if (session >= 0) {
    const saved = callPlugin(session, "session:append", role + "\n" + content);
    if (saved.isOk() == false) printError("agent: sesión: " + saved.error());
  }
}

// 3. Bucle del agente.
let system: string = systemText;
if (toolHelp.length > 0) {
  system = system + "\n\nHerramientas disponibles (nombre: descripción):\n" + toolHelp;
}
let transcript: string = record("system", system) + record("user", request);
remember("user", request);

let answered: boolean = false;
for (let step = 0; step < maxSteps && answered == false; step++) {
  const reply = callPlugin(llm, "llm", transcript);
  if (reply.isOk() == false) {
    fail(reply.error());
  }
  const parts: string[] = reply.value().split("\n");
  if (parts[0] == "tool") {
    const toolName: string = parts.length > 1 ? parts[1] : "";
    const argumentText: string = parts.length > 2 ? parts.slice(2).join("\n") : "";
    const call: string = "CALL " + toolName + " " + argumentText;
    transcript = transcript + record("assistant", call);
    remember("assistant", call);
    const handle: number = findService(serviceNames, serviceHandles, "tool:" + toolName);
    let result: string = "";
    if (handle < 0) {
      result = "error: no existe la herramienta " + toolName;
    } else {
      const done = callPlugin(handle, "tool:" + toolName, argumentText);
      result = done.isOk() ? done.value() : "error: " + done.error();
    }
    transcript = transcript + record("tool", result);
    remember("tool", result);
  } else {
    const answer: string = parts.slice(1).join("\n");
    print(answer);
    remember("assistant", answer);
    answered = true;
  }
}
if (answered == false) {
  fail("sin respuesta final tras " + toString(maxSteps) + " pasos");
}
