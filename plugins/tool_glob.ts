// Herramienta "glob": busca ficheros por su nombre. No pide permiso: solo enseña
// nombres de dentro de tool_root. Argumento: JSON {"pattern", "path"?}.
import { option, shellQuote } from "../common";
import { line, field } from "../views";
import { realPath, resolveInside } from "../paths";
import { globRegex, limited } from "../search";

let root: string = ".";

@dlexport("plugin_info") function info(): string { return "tool-glob\ntool:glob\ntool:glob: busca ficheros por su nombre"; }

@dlexport("plugin_schema") function schema(): string {
  return "{\"name\":\"glob\",\"description\":\"Busca ficheros del proyecto por su nombre: *.ts, src/**/*.{ts,tsx}… Úsala en vez de find o ls con bash.\",\"parameters\":{\"type\":\"object\",\"properties\":{\"pattern\":{\"type\":\"string\"},\"path\":{\"type\":\"string\",\"description\":\"carpeta donde buscar; por defecto, el proyecto\"}},\"required\":[\"pattern\"]}}";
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
  const resolved = resolveInside(root, wanted.length == 0 ? "." : wanted);
  if (resolved.isOk() == false) return err<string>(resolved.error());
  const real: string = resolved.value();
  const prefix: string = real == root ? "" : real.substring(root.length + 1) + "/";
  return ok("exec\n60\ncd " + shellQuote(real) + " && { if command -v rg >/dev/null 2>&1; then rg --no-config --files --hidden --sort path --glob '!.git'; else find . '(' -name .git -o -name node_modules ')' -prune -o -type f -print | sort; fi; } 2>&1 | sed 's,^\\./,,' | grep -E -e " + shellQuote(globRegex(pattern)) + " 2>&1 | " + limited(shellQuote(prefix)));
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal" || field(payload, "pattern").length == 0) return ok("");
  const path: string = field(payload, "path");
  return ok(line("title", "glob " + field(payload, "pattern") + (path.length > 0 ? " en " + path : "")));
}
