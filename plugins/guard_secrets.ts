// Las claves no le llegan al modelo, ni salen. Servicios:
//
//   hook:tool.result  tapa las que haya en lo que devuelve una herramienta
//   hook:output.file  y en las salidas largas que se guardan en un fichero
//   hook:tool.check   pregunta si una llamada lleva una clave, e impide escribir en un fichero lo que ya está tapado
//
// Va detrás de los demás (":last"): lo que haya cambiado otro plugin también se mira. Si falla, el resultado no se
// enseña (tui/hooks.ts). Qué reconoce, en guard/secrets.ts: no es infalible.
import { readFileSync, writeFileSync } from "estatic:fs";
import { parseTranscript } from "../common";
import { cover, environmentSecrets, hidden, secretsIn } from "../guard/secrets";
import { storedValues } from "../keys";

const maxSeen: number = 500;
let seen: string[] = [];      // las del entorno y las que se han ido tapando
let fixed: number = 0;        // cuántas son del entorno

@dlexport("plugin_info") function info(): string { return "guard-secrets\nhook:tool.result:last,hook:output.file,hook:tool.check:last\nhook:tool.result: tapa las claves en lo que lee el modelo y avisa si van a salir"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  seen = environmentSecrets();
  fixed = seen.length;
  return ok("");
}

// Las guardadas se leen cada vez: se pueden poner en marcha.
function known(): string[] { return [...seen, ...storedValues().filter((value: string): boolean => seen.includes(value) == false)]; }

function clean(text: string): string {
  const found: string[] = secretsIn(text, known());
  for (const value of found) { if (seen.includes(value) == false) seen.push(value); }
  if (seen.length > maxSeen) seen = [...seen.slice(0, fixed), ...seen.slice(seen.length - (maxSeen - Math.min(fixed, maxSeen)))];
  return cover(text, found);
}

function check(tool: string, args: string): string {
  if (args.includes(hidden) && ["write", "edit", "bash"].includes(tool)) return "deny\nlleva " + hidden + ", que es una clave que no se te enseña: escribirlo la borraría. Cambia solo lo que no la lleve, o pídele a la persona que lo haga";
  if (["read", "grep", "glob"].includes(tool)) return "pass";
  if (args.includes("-----BEGIN ") && args.includes("PRIVATE KEY-----")) return "ask\nlleva una clave privada";
  // En el JSON, las comillas y los saltos van con barra: separados se reconocen mejor.
  return secretsIn(args.replaceAll("\\n", "\n").replaceAll("\\\"", "\""), known()).length > 0 ? "ask\nlleva una clave" : "pass";
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const values: string[] = parsed.value().contents;
  if (values.length < 2) return err<string>("faltan datos");
  if (service == "hook:tool.check") return ok(check(values[0], values[1]));
  if (service == "hook:tool.result") {
    const text: string = clean(values[2]);
    return ok(text == values[2] ? "pass" : "replace\n" + text);
  }
  if (service == "hook:output.file") {
    const read = readFileSync(values[1]);
    if (read.isOk() == false) return err<string>("no se puede leer " + values[1]);
    const text: string = clean(read.value());
    if (text != read.value() && writeFileSync(values[1], text).isOk() == false) return err<string>("no se puede escribir " + values[1]);
    return ok("pass");
  }
  return err<string>("servicio desconocido: " + service);
}
