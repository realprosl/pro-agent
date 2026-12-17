// Un plugin del agente es una librería dinámica de Estatic (etsc build --shared) que exporta,
// con @dlexport:
//   plugin_info()                      -> "nombre\nservicios separados por comas\ndescripción (una línea por servicio)"
//   plugin_configure(opciones)         -> opcional; opciones "clave=valor", una por línea
//   plugin_call(servicio, carga)       -> atiende un servicio (todo texto)
// Aquí está lo que el agente hace con esa convención, sobre estatic:dynlib.
import { openLibrary, libraryExports, callLibrary } from "estatic:dynlib";

// Carga el plugin y comprueba que cumple la convención.
export function loadPlugin(path: string): Result<number, string> {
  const library = openLibrary(path);
  if (library.isOk() == false) return library;
  const exported: string = libraryExports(library.value());
  if (exported.includes("plugin_info(") == false || exported.includes("plugin_call(") == false) {
    return err<number>(path + ": no es un plugin del agente (faltan plugin_info y plugin_call)");
  }
  return library;
}

function infoLines(handle: number): string[] {
  const info = callLibrary(handle, "plugin_info", []);
  if (info.isOk() == false) return [];
  return info.value().split("\n");
}

// Nombre del plugin.
export function pluginName(handle: number): string {
  const lines: string[] = infoLines(handle);
  return lines.length > 0 ? lines[0] : "";
}
// Servicios que ofrece, separados por comas ("llm", "tool:time", ...).
export function pluginProvides(handle: number): string {
  const lines: string[] = infoLines(handle);
  return lines.length > 1 ? lines[1] : "";
}
// Una línea por servicio con su descripción (para contárselo al modelo).
export function pluginDescribe(handle: number): string {
  const lines: string[] = infoLines(handle);
  return lines.length > 2 ? lines.slice(2).join("\n") : "";
}
// Pasa las opciones al plugin; si no tiene plugin_configure, no hace nada.
export function configurePlugin(handle: number, options: string): Result<boolean, string> {
  if (libraryExports(handle).includes("plugin_configure(") == false) return ok(true);
  const done = callLibrary(handle, "plugin_configure", [options]);
  if (done.isOk() == false) return err<boolean>(pluginName(handle) + ": " + done.error());
  return ok(true);
}
// Pide un servicio al plugin.
export function callPlugin(handle: number, service: string, payload: string): Result<string, string> {
  const done = callLibrary(handle, "plugin_call", [service, payload]);
  if (done.isOk() == false) return err<string>(pluginName(handle) + ": " + done.error());
  return done;
}
// Definición JSON de la herramienta que ofrece el plugin, o "" si no tiene.
export function pluginSchema(handle: number): string {
  if (libraryExports(handle).includes("plugin_schema(") == false) return "";
  const done = callLibrary(handle, "plugin_schema", []);
  return done.isOk() ? done.value() : "";
}
