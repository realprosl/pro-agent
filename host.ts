// Un plugin del agente es una librería dinámica de Estatic (etsc build --shared) que exporta,
// con @dlexport:
//   plugin_info()                      -> "nombre\nservicios separados por comas\ndescripción (una línea por servicio)"
//   plugin_configure(opciones)         -> opcional; opciones "clave=valor", una por línea
//   plugin_call(servicio, carga)       -> la lógica: atiende un servicio (todo texto)
//   plugin_view(superficie, servicio, carga) -> opcional, la vista: cómo se enseña esa carga
//                                         ("terminal": registros de views.ts; "html": un trozo de HTML; "" si no la tiene)
// Aquí está lo que el agente hace con esa convención, sobre estatic:dynlib.
import { openLibrary, closeLibrary, libraryExports, callLibrary } from "estatic:dynlib";
import { spawnSync } from "estatic:child_process";
import { copyFileSync, rmSync } from "estatic:fs";

// Abre una copia temporal y la borra (el sistema la conserva mientras se use). Así
// se puede recompilar un plugin cargado, y al recargarlo entra el código nuevo:
// dlopen devolvería la librería ya abierta si la ruta fuera la misma.
function openCopy(path: string): Result<number, string> {
  const made = spawnSync("mktemp", ["-d"]);
  if (made.status != 0) return openLibrary(path);
  const folder: string = made.stdout.trim();
  const copy: string = folder + "/plugin.so";
  const copied = copyFileSync(path, copy);
  if (copied.isOk()) {
    const library = openLibrary(copy);
    rmSync(folder, { recursive: true });
    if (library.isOk()) return library;
  } else rmSync(folder, { recursive: true });
  return openLibrary(path);   // da el error con la ruta de verdad
}

// Carga el plugin y comprueba que cumple la convención.
export function loadPlugin(path: string): Result<number, string> {
  const library = openCopy(path);
  if (library.isOk() == false) return library;
  const exported: string = libraryExports(library.value());
  if (exported.includes("plugin_info(") == false || exported.includes("plugin_call(") == false) {
    closeLibrary(library.value());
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
// La vista de una carga en una superficie, o "" si el plugin no la tiene.
export function pluginView(handle: number, surface: string, service: string, payload: string): string {
  if (libraryExports(handle).includes("plugin_view(") == false) return "";
  const done = callLibrary(handle, "plugin_view", [surface, service, payload]);
  return done.isOk() ? done.value() : "";
}
export function hasView(handle: number): boolean { return libraryExports(handle).includes("plugin_view("); }
export function unloadPlugin(handle: number): void { closeLibrary(handle); }
// Definición JSON de la herramienta que ofrece el plugin, o "" si no tiene.
export function pluginSchema(handle: number): string {
  if (libraryExports(handle).includes("plugin_schema(") == false) return "";
  const done = callLibrary(handle, "plugin_schema", []);
  return done.isOk() ? done.value() : "";
}
