// Herramienta "agent": encarga una investigación a otro pro-agent con su propio
// contexto. El plugin solo dice qué pedirle ("agent\\n<petición>"); lo lanza el núcleo
// (tui/subagent.ts). Como nadie puede contestarle, solo hace lo que no necesita permiso.
import process from "estatic:process";
import { line, field, chomp } from "../views";

// Un agente encargado no encarga a otros.
function nested(): boolean { return (process.env["PRO_AGENT_CHILD"] ?? "").length > 0; }

@dlexport("plugin_info") function info(): string { return "tool-agent\ntool:agent\ntool:agent: encarga una investigación a otro agente"; }

@dlexport("plugin_schema") function schema(): string {
  if (nested()) return "";
  return "{\"name\":\"agent\",\"description\":\"Encarga a otro agente una investigación larga (leer muchos ficheros, localizar algo) y devuelve solo su conclusión, sin llenar esta conversación. Puede leer y buscar, no cambiar nada. No ve esta conversación: dale todo lo que necesite y di qué debe responder.\",\"parameters\":{\"type\":\"object\",\"properties\":{\"prompt\":{\"type\":\"string\"}},\"required\":[\"prompt\"]}}";
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (nested()) return err<string>("un agente encargado no puede encargar a otro");
  const prompt: string = field(payload, "prompt");
  if (prompt.trim().length == 0) return err<string>("argumentos no válidos (hace falta prompt)");
  return ok("agent\n" + prompt);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal" || field(payload, "prompt").length == 0) return ok("");
  return ok(line("title", "agente") + line("plain", chomp(field(payload, "prompt"))));
}
