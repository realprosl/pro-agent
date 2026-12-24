// Herramienta "edit": sustituye un texto exacto y único de un fichero.
// Argumento: JSON {"path", "oldText", "newText"}.
import { readFileSync, writeFileSync } from "estatic:fs";
import JSON from "estatic:json";
import { line, field, chomp } from "../views";
import { option } from "../common";
import { realPath, resolveInside } from "../paths";

class Args { path: string; oldText: string; newText: string;
  constructor() { this.path = ""; this.oldText = ""; this.newText = ""; } }

let root: string = ".";

@dlexport("plugin_info") function info(): string { return "tool-edit\ntool:edit\ntool:edit: sustituye un texto exacto en un fichero"; }

@dlexport("plugin_schema") function schema(): string {
  return "{\"name\":\"edit\",\"description\":\"Sustituye oldText por newText en un fichero. oldText debe aparecer exactamente una vez, con los mismos espacios y saltos de línea.\",\"parameters\":{\"type\":\"object\",\"properties\":{\"path\":{\"type\":\"string\"},\"oldText\":{\"type\":\"string\"},\"newText\":{\"type\":\"string\"}},\"required\":[\"path\",\"oldText\",\"newText\"]}}";
}

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  root = realPath(option(options, "tool_root", "."));
  if (root.length == 0) return err<string>("tool_root no existe");
  return ok("");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = JSON.parse<Args>(payload);
  if (parsed.isOk() == false) return err<string>("argumentos no válidos (hacen falta path, oldText y newText)");
  const args: Args = parsed.value();
  if (args.oldText.length == 0) return err<string>("oldText está vacío");
  const resolved = resolveInside(root, args.path);
  if (resolved.isOk() == false) return err<string>(resolved.error());
  const data = readFileSync(resolved.value());
  if (data.isOk() == false) return err<string>("no se puede leer: " + args.path);
  const text: string = data.value();
  const at: number = text.indexOf(args.oldText);
  if (at < 0) return err<string>("oldText no aparece en " + args.path);
  if (text.indexOf(args.oldText, at + 1) >= 0) return err<string>("oldText aparece más de una vez; añade contexto");
  const next: string = text.substring(0, at) + args.newText + text.substring(at + args.oldText.length);
  const written = writeFileSync(resolved.value(), next);
  if (written.isOk() == false) return err<string>("no se puede escribir: " + args.path);
  const line: number = text.substring(0, at).split("\n").length;
  return ok("done\neditado " + args.path + " (línea " + numberToString(line) + ")");
}

// Lo que se enseña también al pedir permiso: no puede ocultar nada de la llamada.
@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  const path: string = field(payload, "path");
  if (path.length == 0) return ok("");
  const next: string = field(payload, "newText");
  return ok(line("title", "edit " + path) + line("del", chomp(field(payload, "oldText"))) + (next.length > 0 ? line("add", chomp(next)) : ""));
}
