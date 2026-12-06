// Plugin "session:append": añade cada mensaje a un fichero de texto (opción
// session_file). Sin session_file no hace nada. Payload: "<rol>\n<contenido>".
import { appendFileSync } from "estatic:fs";
import { definePlugin, onConfigure } from "estatic:plugin";
import { option } from "../common";

let file: string = "";

function configure(options: string): Result<string> {
  file = option(options, "session_file", "");
  return ok("");
}

function call(service: string, payload: string): Result<string> {
  if (service != "session:append") return err<string>("servicio desconocido: " + service);
  if (file.length == 0) return ok("");
  const eol: number = payload.indexOf("\n");
  const role: string = eol < 0 ? payload : payload.substring(0, eol);
  const body: string = eol < 0 ? "" : payload.substring(eol + 1);
  const written = appendFileSync(file, "[" + role + "] " + body + "\n");
  if (written.isOk() == false) return err<string>("no se puede escribir " + file + ": " + written.error().message);
  return ok("");
}

onConfigure(configure);
definePlugin("session-log", "session:append", "session:append: guarda un mensaje en el fichero de sesión", call);
