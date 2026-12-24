// Herramienta "write": crea o sobrescribe un fichero dentro de tool_root.
// Argumento: JSON {"path", "content"}.
import { writeFileSync, mkdirSync } from "estatic:fs";
import { dirname } from "estatic:path";
import JSON from "estatic:json";
import { line, field, chomp } from "../views";
import { option } from "../common";
import { realPath, resolveInside } from "../paths";

class Args { path: string; content: string; constructor() { this.path = ""; this.content = ""; } }

let root: string = ".";

@dlexport("plugin_info") function info(): string { return "tool-write\ntool:write\ntool:write: crea o sobrescribe un fichero"; }

@dlexport("plugin_schema") function schema(): string {
  return "{\"name\":\"write\",\"description\":\"Crea un fichero o lo sobrescribe entero. Crea las carpetas que falten.\",\"parameters\":{\"type\":\"object\",\"properties\":{\"path\":{\"type\":\"string\"},\"content\":{\"type\":\"string\"}},\"required\":[\"path\",\"content\"]}}";
}

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  root = realPath(option(options, "tool_root", "."));
  if (root.length == 0) return err<string>("tool_root no existe");
  return ok("");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = JSON.parse<Args>(payload);
  if (parsed.isOk() == false) return err<string>("argumentos no válidos (hacen falta path y content)");
  const args: Args = parsed.value();
  const resolved = resolveInside(root, args.path);
  if (resolved.isOk() == false) return err<string>(resolved.error());
  const real: string = resolved.value();
  const made = mkdirSync(dirname(real), { recursive: true });
  if (made.isOk() == false) return err<string>("no se puede crear la carpeta de " + args.path);
  const written = writeFileSync(real, args.content);
  if (written.isOk() == false) return err<string>("no se puede escribir: " + args.path);
  return ok("done\nescrito " + args.path + " (" + numberToString(args.content.length) + " bytes)");
}

// Lo que se enseña también al pedir permiso: no puede ocultar nada de la llamada.
@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  const path: string = field(payload, "path");
  if (path.length == 0) return ok("");
  return ok(line("title", "write " + path) + line("add", chomp(field(payload, "content"))));
}
