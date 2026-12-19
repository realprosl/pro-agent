// Herramienta "bash": el plugin solo dice qué ejecutar ("exec\n<segundos>\n<orden>");
// lo ejecuta el núcleo sin bloquear la interfaz y lo puede cancelar.
// Argumento: JSON {"command", "timeout"?}.
import JSON from "estatic:json";
import { line, field, chomp } from "../views";

class Args { command: string; timeout: number | undefined;
  constructor() { this.command = ""; this.timeout = undefined; } }

@dlexport("plugin_info") function info(): string { return "tool-bash\ntool:bash\ntool:bash: ejecuta una orden de shell"; }

@dlexport("plugin_schema") function schema(): string {
  return "{\"name\":\"bash\",\"description\":\"Ejecuta una orden de shell en la carpeta del proyecto y devuelve su salida. timeout en segundos (por defecto 120).\",\"parameters\":{\"type\":\"object\",\"properties\":{\"command\":{\"type\":\"string\"},\"timeout\":{\"type\":\"integer\"}},\"required\":[\"command\"]}}";
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = JSON.parse<Args>(payload);
  if (parsed.isOk() == false) return err<string>("argumentos no válidos (hace falta command)");
  const args: Args = parsed.value();
  if (args.command.length == 0) return err<string>("orden vacía");
  const seconds: number = args.timeout === undefined ? 120 : Math.max(1, Math.min(3600, args.timeout));
  return ok("exec\n" + numberToString(seconds) + "\n" + args.command);
}

// Lo que se enseña también al pedir permiso: no puede ocultar nada de la llamada.
@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  const command: string = field(payload, "command");
  if (command.length == 0) return ok("");
  const timeout: string = field(payload, "timeout");
  return ok(line("command", chomp(command)) + (timeout.length > 0 ? line("plain", "(máximo " + timeout + " s)") : ""));
}
