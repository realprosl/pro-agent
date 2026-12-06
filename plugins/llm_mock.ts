// Plugin "llm": modelo simulado y determinista, para probar el bucle sin red.
//   - si el usuario menciona la hora   -> pide la herramienta `time`
//   - si dice "lee <fichero>"          -> pide `read_file <fichero>`
//   - tras una herramienta             -> responde con su resultado
//   - en cualquier otro caso           -> repite lo que dijo el usuario
// Respuesta: "text\n<contenido>" o "tool\n<herramienta>\n<argumento>".
import { parseTranscript } from "../common";

@dlexport("plugin_info") function info(): string { return "llm-mock\nllm\nllm: modelo simulado (pruebas sin red)"; }

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service != "llm") return err<string>("servicio desconocido: " + service);
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const roles: string[] = parsed.value().roles;
  const contents: string[] = parsed.value().contents;
  if (roles.length == 0) return err<string>("transcripción vacía");
  const role: string = roles[roles.length - 1];
  const last: string = contents[contents.length - 1];
  if (role == "tool") return ok("text\nResultado de la herramienta: " + last);
  if (role != "user") return err<string>("el último mensaje debe ser del usuario o de una herramienta");
  if (last.includes("hora")) return ok("tool\ntime\n");
  if (last.startsWith("lee ")) return ok("tool\nread_file\n" + last.substring(4));
  return ok("text\neco: " + last);
}

