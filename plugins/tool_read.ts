// Herramienta "read": lee un fichero (con offset/limit) o lista una carpeta.
// Argumento: JSON {"path", "offset"?, "limit"?}. Solo dentro de tool_root (y las
// salidas largas que guarda el núcleo).
import { readFileSync, readdirSync, statSync } from "estatic:fs";
import JSON from "estatic:json";
import { line, field } from "../views";
import { option, page } from "../common";
import { realPath, resolveReadable } from "../paths";

class Args { path: string; offset: number | undefined; limit: number | undefined;
  constructor() { this.path = ""; this.offset = undefined; this.limit = undefined; } }

let root: string = ".";
const maxFile: number = 4194304;

@dlexport("plugin_info") function info(): string { return "tool-read\ntool:read\ntool:read: lee un fichero o lista una carpeta"; }

@dlexport("plugin_schema") function schema(): string {
  return "{\"name\":\"read\",\"description\":\"Lee un fichero de texto, o lista una carpeta. Para ficheros grandes usa offset (línea inicial, desde 1) y limit.\",\"parameters\":{\"type\":\"object\",\"properties\":{\"path\":{\"type\":\"string\"},\"offset\":{\"type\":\"integer\"},\"limit\":{\"type\":\"integer\"}},\"required\":[\"path\"]}}";
}

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  root = realPath(option(options, "tool_root", "."));
  if (root.length == 0) return err<string>("tool_root no existe");
  return ok("");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = JSON.parse<Args>(payload);
  if (parsed.isOk() == false) return err<string>("argumentos no válidos: " + payload);
  const args: Args = parsed.value();
  const resolved = resolveReadable(root, args.path);
  if (resolved.isOk() == false) return err<string>(resolved.error());
  const real: string = resolved.value();
  const info = statSync(real);
  if (info.isOk() == false) return err<string>("no existe: " + args.path);
  if (info.value().isDirectory()) {
    const entries = readdirSync(real);
    if (entries.isOk() == false) return err<string>("no se puede abrir la carpeta: " + args.path);
    const names: string[] = [];
    for (const name of entries.value()) {
      const child = statSync(real + "/" + name);
      names.push(child.isOk() && child.value().isDirectory() ? name + "/" : name);
    }
    names.sort();
    return ok("done\n" + names.join("\n"));
  }
  if (info.value().size > maxFile) return err<string>("fichero demasiado grande (usa bash): " + args.path);
  const data = readFileSync(real);
  if (data.isOk() == false) return err<string>("no se puede leer: " + args.path);
  return ok("done\n" + page(data.value(), args.offset === undefined ? 1 : args.offset, args.limit === undefined ? 0 : args.limit));
}

// Lo que se enseña también al pedir permiso: no puede ocultar nada de la llamada.
@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  const path: string = field(payload, "path");
  if (path.length == 0) return ok("");
  const from: string = field(payload, "offset");
  const count: string = field(payload, "limit");
  return ok(line("title", "read " + path + (from.length > 0 ? " desde la línea " + from : "") + (count.length > 0 ? " (" + count + " líneas)" : "")));
}
