// Plugins dinámicos: carga librerías .so/.dylib (dlopen) que exportan la ABI C
// de native/ets_plugin.h y les pide servicios como texto. Sin excepciones: lo que
// puede fallar devuelve Result.
//
//   import { loadPlugin, pluginName, pluginProvides, callPlugin } from "estatic:plugin";
//   const h = loadPlugin("./libtool_time.so");           // Result<number, string>
//   if (h.isOk()) { const r = callPlugin(h.value(), "tool:time", ""); }
//
// Un plugin escrito en C/C++ solo necesita incluir ets_plugin.h y exportar
// `ets_plugin_entry`. Ejemplos en plugins/. Solo Linux y macOS.

@include("lib/plugin/native/ets_plugin_host.hpp")
@link("dl")
@cpp_native("estatic_plugin::load") function nativeLoad(path: string): Result<number, string>;
@cpp_native("estatic_plugin::name") function nativeName(handle: number): string;
@cpp_native("estatic_plugin::provides") function nativeProvides(handle: number): string;
@cpp_native("estatic_plugin::describe") function nativeDescribe(handle: number): string;
@cpp_native("estatic_plugin::configure") function nativeConfigure(handle: number, options: string): Result<boolean, string>;
@cpp_native("estatic_plugin::call") function nativeCall(handle: number, service: string, payload: string): Result<string, string>;
@cpp_native("estatic_plugin::unload") function nativeUnload(handle: number): boolean;

// Carga el plugin de esa ruta y devuelve su handle.
export function loadPlugin(path: string): Result<number, string> { return nativeLoad(path); }
// Nombre del plugin ("" si el handle no es válido).
export function pluginName(handle: number): string { return nativeName(handle); }
// Servicios que ofrece, separados por comas ("llm", "tool:time", ...).
export function pluginProvides(handle: number): string { return nativeProvides(handle); }
// Una línea por servicio con su descripción (para contárselo al modelo).
export function pluginDescribe(handle: number): string { return nativeDescribe(handle); }
// Opciones "clave=valor", una por línea. Un plugin sin configure() las ignora.
export function configurePlugin(handle: number, options: string): Result<boolean, string> { return nativeConfigure(handle, options); }
// Pide un servicio al plugin; payload y resultado son texto.
export function callPlugin(handle: number, service: string, payload: string): Result<string, string> { return nativeCall(handle, service, payload); }
// Descarga la librería. Después de esto el handle deja de valer.
export function unloadPlugin(handle: number): boolean { return nativeUnload(handle); }
