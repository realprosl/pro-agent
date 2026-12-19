// Configuración y plugins: qué servicio atiende cada librería.
import { readFileSync } from "estatic:fs";
import { dirname, join, isAbsolute } from "estatic:path";
import { parseInt } from "estatic:number";
import { signal } from "easy-tui/tui";
import { loadPlugin, pluginName, pluginProvides, pluginSchema, configurePlugin, callPlugin } from "../host";

let names: string[] = [];
let handles: number[] = [];
let schemas: string[] = [];
let maxSteps: number = 50;
let systemText: string = "Eres pro-agent, un agente de programación que trabaja en la terminal del usuario. Usa las herramientas para leer antes de cambiar, haz cambios pequeños y comprueba el resultado. Responde breve.";
let confirmList: string = "write,edit,bash";
let shareKey: boolean = false;

function findService(service: string): number {
  for (let i = 0; i < names.length; i++) { if (names[i] == service) return handles[i]; }
  return -1;
}

export function hasService(service: string): boolean { return findService(service) >= 0; }
export function stepLimit(): number { return maxSteps; }
export function basePrompt(): string { return systemText; }
export function toolDefinitions(): string { return schemas.join("\n"); }
export function needsConfirmation(tool: string): boolean {
  for (const name of confirmList.split(",")) { if (name.trim() == tool) return true; }
  return false;
}
export function allowAll(): void { confirmList = ""; }

export function toolNames(): string {
  const out: string[] = [];
  for (const name of names) { if (name.startsWith("tool:")) out.push(name.substring(5)); }
  return out.join(", ");
}

export function callService(service: string, payload: string): Result<string, string> {
  const handle: number = findService(service);
  if (handle < 0) return err<string>("ningún plugin ofrece " + service);
  return callPlugin(handle, service, payload);
}

// Variables de entorno que no deben ver las órdenes (las claves del modelo).
export function hiddenVariables(): string[] {
  if (shareKey || hasService("llm:secrets") == false) return [];
  const found = callService("llm:secrets", "");
  if (found.isOk() == false) return [];
  return found.value().split(",").filter((name: string): boolean => name.length > 0);
}

/** El modelo en uso, para el pie. */
export const modelName = signal<string>("?");

// Cambia de modelo ("" = deja el que hay) y devuelve cuál queda.
export function selectModel(name: string): Result<string, string> {
  const model = callService("llm:model", name);
  if (model.isOk()) modelName.set(model.value());
  return model;
}

// `path` debe ser absoluta: las rutas de los plugins son relativas a su carpeta.
export function loadConfig(path: string): Result<boolean, string> {
  const text = readFileSync(path);
  if (text.isOk() == false) return err<boolean>("no se puede leer " + path);
  const baseDir: string = dirname(path);
  const plugins: string[] = [];
  let options: string = "";
  for (const rawLine of text.value().split("\n")) {
    const line: string = rawLine.trim();
    if (line.length == 0 || line.startsWith("#")) continue;
    const space: number = line.indexOf(" ");
    const command: string = space < 0 ? line : line.substring(0, space);
    const rest: string = space < 0 ? "" : line.substring(space + 1).trim();
    if (command == "plugin") {
      plugins.push(isAbsolute(rest) ? rest : join(baseDir, rest));
    } else if (command == "option") {
      const split: number = rest.indexOf(" ");
      const key: string = split < 0 ? rest : rest.substring(0, split);
      const value: string = split < 0 ? "" : rest.substring(split + 1).trim();
      if (key == "max_steps") maxSteps = parseInt(value);
      else if (key == "system") systemText = value;
      else if (key == "confirm") confirmList = value == "none" ? "" : value;
      else if (key == "share_key") shareKey = value == "on";
      options = options + key + "=" + value + "\n";
    } else {
      return err<boolean>("orden desconocida en " + path + ": " + command);
    }
  }
  for (const pluginPath of plugins) {
    const loaded = loadPlugin(pluginPath);
    if (loaded.isOk() == false) return err<boolean>(loaded.error());
    const handle: number = loaded.value();
    const configured = configurePlugin(handle, options);
    if (configured.isOk() == false) return err<boolean>(configured.error());
    for (const service of pluginProvides(handle).split(",")) {
      const name: string = service.trim();
      if (name.length == 0) continue;
      if (findService(name) >= 0) return err<boolean>("el servicio " + name + " lo ofrecen dos plugins");
      names.push(name);
      handles.push(handle);
    }
    const schema: string = pluginSchema(handle);
    if (schema.length > 0) schemas.push(schema);
  }
  if (findService("llm:request") < 0 || findService("llm:event") < 0) return err<boolean>("ningún plugin ofrece un modelo en streaming (llm:request y llm:event)");
  return ok(true);
}
