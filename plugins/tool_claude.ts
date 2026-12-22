// Herramienta "claude": encarga una tarea a Claude Code, el programa oficial, con la sesión que
// tengas iniciada en él. Es la forma de usar tu suscripción de Claude desde pro-agent: aquí no se
// inicia sesión ni se toca ninguna credencial, solo se ejecuta `claude -p`.
//
//   tool:claude       JSON {"prompt", "edit"?, "session"?}
//   hook:tool.check   con edit pregunta siempre
//   command:claude    /claude: si está instalado y con qué cuenta
//
// Opciones: claude_model (el suyo si no se dice), claude_auth (login, por defecto, o env para que
// use ANTHROPIC_API_KEY si está puesta).
import process from "estatic:process";
import { existsSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { parseTranscript, shellQuote, option } from "../common";
import { line, field, chomp } from "../views";

let model: string = "";
let login: boolean = true;

@dlexport("plugin_info") function info(): string { return "claude\ntool:claude,hook:tool.check,command:claude\ntool:claude: encarga una tarea a Claude Code, con tu suscripción\ncommand:claude: Claude Code: si está y con qué cuenta"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  model = option(options, "claude_model", "");
  const auth: string = option(options, "claude_auth", "login");
  if (auth != "login" && auth != "env") return err<string>("claude_auth tiene que ser login o env");
  login = auth == "login";
  return ok("");
}

function program(): string {
  for (const folder of [...(process.env["PATH"] ?? "").split(":"), (process.env["HOME"] ?? "") + "/.local/bin"]) if (folder.startsWith("/") && existsSync(folder + "/claude")) return folder + "/claude";
  return "";
}
// Con -p, una clave en el entorno manda sobre la suscripción y se cobraría aparte.
function start(): string { return (login ? "env -u ANTHROPIC_API_KEY -u ANTHROPIC_AUTH_TOKEN " : "") + shellQuote(program()); }

// Un agente encargado no encarga a otros, y sin el programa el modelo no la ve.
function available(): boolean { return (process.env["PRO_AGENT_CHILD"] ?? "").length == 0 && program().length > 0; }

@dlexport("plugin_schema") function schema(): string {
  if (available() == false) return "";
  return "{\"name\":\"claude\",\"description\":\"Encarga una tarea a Claude Code, otro agente, en la carpeta del proyecto. Úsala si el usuario lo pide, o para una segunda opinión en algo difícil: gasta su suscripción. Solo lee y busca, salvo con edit, que además cambia ficheros y pide permiso al usuario. No ve esta conversación: dale todo lo que necesite. Devuelve su respuesta y un número de sesión para seguir con él.\",\"parameters\":{\"type\":\"object\",\"properties\":{\"prompt\":{\"type\":\"string\"},\"edit\":{\"type\":\"boolean\",\"description\":\"puede cambiar ficheros\"},\"session\":{\"type\":\"string\",\"description\":\"la de una respuesta anterior, para seguir esa conversación\"}},\"required\":[\"prompt\"]}}";
}

function hex(text: string): boolean { return text.split("").every((c: string): boolean => (c >= "0" && c <= "9") || (c >= "a" && c <= "f")); }
function validSession(text: string): boolean {
  const parts: string[] = text.split("-");
  return text.length == 36 && parts.length == 5 && parts.every(hex);
}

// De un proyecto que no es tuyo no se cargan sus ajustes ni sus servidores MCP: con -p se
// ejecutarían sin preguntar.
function run(prompt: string, edit: boolean, session: string): string {
  const flags: string = " -p --setting-sources user --strict-mcp-config --disable-slash-commands --permission-mode " + (edit ? "acceptEdits" : "dontAsk")
    + " --tools " + (edit ? "Read,Glob,Grep,Edit,Write" : "Read,Glob,Grep") + (model.length > 0 ? " --model " + shellQuote(model) : "");
  return "exec\n1800\n"
    + (session.length > 0 ? "s=" + session + "; set -- --resume \"$s\"\n" : "s=$(cat /proc/sys/kernel/random/uuid 2>/dev/null || uuidgen | tr A-F a-f); set -- --session-id \"$s\"\n")
    + "printf '%s' " + shellQuote(prompt) + " | " + start() + flags + " \"$@\"; r=$?\n"
    + "[ $r -eq 0 ] && printf '\\n[sesión %s]\\n' \"$s\"; exit $r";
}

function command(values: string[]): Result<string> {
  const found: string = program();
  if (found.length == 0) return ok("done\nClaude Code no está instalado: https://code.claude.com/docs/en/setup\nDespués ejecuta claude una vez, inicia sesión con tu cuenta y abre pro-agent de nuevo");
  if (values.length == 1) return ok("exec\n20\n" + start() + " auth status --text 2>&1");
  const text: string = values[1];
  const eol: number = text.indexOf("\n");
  return ok("done\n" + (eol < 0 ? text : text.substring(eol + 1)).trim() + "\nPrograma: " + found + (login ? "\nUsa la sesión de Claude Code, no ANTHROPIC_API_KEY" : "\nSi ANTHROPIC_API_KEY está puesta, usa esa clave"));
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "tool:claude") {
    const prompt: string = field(payload, "prompt");
    const session: string = field(payload, "session").trim();
    if (available() == false) return err<string>("Claude Code no está instalado");
    if (prompt.trim().length == 0) return err<string>("argumentos no válidos (hace falta prompt)");
    if (prompt.length > 100000) return err<string>("petición demasiado larga: deja el texto en un fichero y di dónde está");
    if (session.length > 0 && validSession(session) == false) return err<string>("sesión no válida: copia la de su respuesta, o no la pongas");
    // Lo que empieza por / lo tomaría por una orden suya.
    return ok(run((prompt.trim().startsWith("/") ? "Tarea: " : "") + prompt, field(payload, "edit") == "true", session));
  }
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const values: string[] = parsed.value().contents;
  if (service == "command:claude") return command(values);
  if (service == "hook:tool.check") return ok(values[0] == "claude" && field(values[1], "edit") == "true" ? "ask\nClaude Code podrá cambiar ficheros de esta carpeta sin volver a preguntar" : "pass");
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal" || field(payload, "prompt").length == 0) return ok("");
  const notes: string[] = [field(payload, "edit") == "true" ? "puede cambiar ficheros" : "", field(payload, "session").length > 0 ? "sigue la sesión " + field(payload, "session") : ""].filter((one: string): boolean => one.length > 0);
  return ok(line("title", "Claude Code" + (notes.length > 0 ? ": " + notes.join(", ") : "")) + line("plain", chomp(field(payload, "prompt"))));
}
