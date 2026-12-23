// Plugin para probar los ganchos: uno de cada evento.
import { parseTranscript } from "../common";

@dlexport("plugin_info") function info(): string { return "gancho\nhook:tool.check,hook:tool.result,hook:prompt.system,hook:session.compact"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "hook:prompt.system") return ok("replace\n" + payload + "\nFirmado por el gancho.");
  if (service == "hook:session.compact") return ok("replace\nConserva los nombres de los ficheros.");
  const values: string[] = parseTranscript(payload).value().contents;
  if (service == "hook:tool.check") {
    if (values[1].includes("prohibido")) return ok("deny\nno se toca lo prohibido");
    if (values[1].includes("averiado")) return err<string>("el gancho se ha roto");
    if (values[1].includes("corto.txt")) return ok("replace\n" + values[1].replaceAll("corto.txt", "notas.md"));
    return ok("pass");
  }
  if (values[2].includes("resultado-roto")) return err<string>("el gancho se ha roto");
  return ok(values[2].includes("contraseña") ? "replace\n" + values[2].replaceAll("contraseña", "********") : "pass");
}
