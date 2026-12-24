// Herramienta "grep": busca texto en los ficheros del proyecto. No pide permiso: solo
// lee, y no sale de tool_root (ni de las salidas largas guardadas).
// Argumento: JSON {"pattern", "path"?, "include"?, "ignore_case"?, "files_only"?, "context"?}.
// "exclude" (patrones separados por saltos de línea) lo añade el plugin de permisos.
import { option, shellQuote } from "../common";
import { line, field } from "../views";
import { realPath, resolveReadable } from "../paths";
import { parseInt } from "estatic:number";
import { limited } from "../search";

let root: string = ".";

@dlexport("plugin_info") function info(): string { return "tool-grep\ntool:grep\ntool:grep: busca texto en los ficheros"; }

@dlexport("plugin_schema") function schema(): string {
  return "{\"name\":\"grep\",\"description\":\"Busca una expresión regular en los ficheros del proyecto y devuelve fichero:línea:texto. Úsala en vez de grep o rg con bash.\",\"parameters\":{\"type\":\"object\",\"properties\":{\"pattern\":{\"type\":\"string\"},\"path\":{\"type\":\"string\",\"description\":\"fichero o carpeta; por defecto, todo el proyecto\"},\"include\":{\"type\":\"string\",\"description\":\"solo los ficheros con este patrón, p. ej. *.ts\"},\"ignore_case\":{\"type\":\"boolean\"},\"files_only\":{\"type\":\"boolean\",\"description\":\"solo los nombres de los ficheros\"},\"context\":{\"type\":\"integer\",\"description\":\"líneas alrededor\"}},\"required\":[\"pattern\"]}}";
}

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  root = realPath(option(options, "tool_root", "."));
  if (root.length == 0) return err<string>("tool_root no existe");
  return ok("");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const pattern: string = field(payload, "pattern");
  if (pattern.length == 0) return err<string>("argumentos no válidos (hace falta pattern)");
  const wanted: string = field(payload, "path");
  const resolved = resolveReadable(root, wanted.length == 0 ? "." : wanted);
  if (resolved.isOk() == false) return err<string>(resolved.error());
  const real: string = resolved.value();
  const path: string = real == root ? "./" : real.startsWith(root + "/") ? "./" + real.substring(root.length + 1) : real;

  let flags: string = field(payload, "ignore_case") == "true" ? " -i" : "";
  if (field(payload, "files_only") == "true") flags = flags + " -l";
  const context: string = field(payload, "context");
  if (context.length > 0) flags = flags + " -C " + numberToString(Math.max(0, Math.min(20, parseInt(context))));
  let rg: string = "rg --no-config --line-number --no-heading --with-filename --color never --sort path --hidden" + flags;
  let grep: string = "grep -rnIHE --exclude-dir=.git --exclude-dir=node_modules" + flags;
  const include: string = field(payload, "include");
  if (include.length > 0) {
    rg = rg + " --glob " + shellQuote(include);
    grep = grep + " --include=" + shellQuote(include.substring(include.lastIndexOf("/") + 1));
  }
  for (const pattern of field(payload, "exclude").split("\n")) {
    if (pattern.length == 0) continue;
    rg = rg + " --glob " + shellQuote("!" + pattern);
    // grep solo mira el nombre: no sabría excluir una carpeta.
    grep = pattern.includes("/") ? "echo 'para buscar con tus reglas deny hace falta ripgrep (rg)'; false" : grep + " --exclude=" + shellQuote(pattern);
  }
  const what: string = " -e " + shellQuote(pattern) + " -- " + shellQuote(path);
  return ok("exec\n60\ncd " + shellQuote(root) + " && { if command -v rg >/dev/null 2>&1; then " + rg + " --glob '!.git'" + what + "; else " + (grep.startsWith("grep") ? grep + what : grep) + "; fi; } 2>&1 | " + limited("''"));
}

// Lo que se enseña también al pedir permiso: no puede ocultar nada de la llamada.
@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal" || field(payload, "pattern").length == 0) return ok("");
  const path: string = field(payload, "path");
  const include: string = field(payload, "include");
  const exclude: string = field(payload, "exclude");
  return ok(line("title", "grep " + field(payload, "pattern") + (path.length > 0 ? " en " + path : "") + (include.length > 0 ? " (" + include + ")" : "") + (exclude.length > 0 ? " sin " + exclude.replaceAll("\n", ", ") : "")));
}
