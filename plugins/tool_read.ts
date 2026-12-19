// Herramienta "read": lee un fichero (con offset/limit) o lista una carpeta.
// Argumento: JSON {"path", "offset"?, "limit"?}. Solo dentro de tool_root.
import { readFileSync, readdirSync, statSync } from "estatic:fs";
import JSON from "estatic:json";
import { option, charStart } from "../common";
import { realPath, resolveInside } from "../paths";

class Args { path: string; offset: number | undefined; limit: number | undefined;
  constructor() { this.path = ""; this.offset = undefined; this.limit = undefined; } }

let root: string = ".";
// Con los avisos tiene que caber en los 30000 que guarda el núcleo: si no, se
// perdería el principio.
const maxBytes: number = 29000;
const maxLines: number = 2000;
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
  const resolved = resolveInside(root, args.path);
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
  const lines: string[] = data.value().split("\n");
  const from: number = args.offset === undefined ? 1 : Math.max(1, args.offset);
  const count: number = args.limit === undefined ? maxLines : Math.min(maxLines, args.limit);
  let out: string = "";
  let i: number = from - 1;
  while (i < lines.length && i < from - 1 + count && out.length + lines[i].length <= maxBytes) {
    out = out + lines[i] + "\n";
    i = i + 1;
  }
  // Una línea que no cabe ni sola se recorta: si no, se pediría siempre el mismo offset.
  if (out.length == 0 && i < lines.length && lines[i].length > maxBytes) {
    out = lines[i].substring(0, charStart(lines[i], maxBytes)) + "\n[línea " + numberToString(i + 1) + " recortada: mide " + numberToString(lines[i].length) + " bytes; usa bash para ver el resto]\n";
    i = i + 1;
  }
  if (i < lines.length) out = out + "[quedan " + numberToString(lines.length - i) + " líneas; sigue con offset " + numberToString(i + 1) + "]";
  return ok("done\n" + out);
}
