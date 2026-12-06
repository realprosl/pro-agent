// Plugin "llm": cliente de la API de chat de DeepSeek (o cualquier servidor
// compatible con /chat/completions). Usa el binario `curl`: la clave y el cuerpo
// viajan por stdin (curl -K -), nunca en la línea de órdenes.
//
// Opciones: llm_model (obligatoria), llm_base_url (por defecto https://api.deepseek.com).
// La clave va en la variable de entorno DEEPSEEK_API_KEY.
//
// Herramientas: se le pide al modelo que, para usar una, responda con una sola
// línea `CALL <herramienta> <argumento>`; el plugin la traduce a "tool\n<nombre>\n<arg>".
// Cualquier otra respuesta es "text\n<contenido>".
import { spawnSync } from "estatic:child_process";
import { parseInt, toString } from "estatic:number";
import process from "estatic:process";
import { option, parseTranscript } from "../common";

@dlexport("plugin_info") function info(): string { return "llm-deepseek\nllm\nllm: DeepSeek (API compatible con chat/completions, vía curl)"; }

let model: string = "";
let baseUrl: string = "https://api.deepseek.com";

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  model = option(options, "llm_model", "");
  const url: string = option(options, "llm_base_url", "");
  if (url.length > 0) baseUrl = url;
  for (let i = 0; i < baseUrl.length; i++) {
    const c: number = baseUrl.charCodeAt(i);
    const allowed: boolean = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c == 58 || c == 47 || c == 46 || c == 95 || c == 45;
    if (allowed == false) return err<string>("llm_base_url contiene caracteres no permitidos");
  }
  if (model.length == 0) return err<string>("falta la opción llm_model");
  return ok("");
}

// Cadena JSON entre comillas.
function jsonString(s: string): string {
  let out: string = "\"";
  let run: number = 0;
  for (let i = 0; i < s.length; i++) {
    const c: number = s.charCodeAt(i);
    let escaped: string = "";
    if (c == 34) escaped = "\\\"";
    else if (c == 92) escaped = "\\\\";
    else if (c == 10) escaped = "\\n";
    else if (c == 13) escaped = "\\r";
    else if (c == 9) escaped = "\\t";
    else if (c < 32) escaped = "\\u00" + (c < 16 ? "0" : "") + toString(c, 16);
    if (escaped.length > 0) {
      out = out + s.substring(run, i) + escaped;
      run = i + 1;
    }
  }
  return out + s.substring(run) + "\"";
}

// Texto del primer "content": "..." tras "message" en la respuesta.
function messageContent(json: string): Result<string> {
  const message: number = json.indexOf("\"message\"");
  if (message < 0) return err<string>("sin message");
  const key: number = json.indexOf("\"content\"", message);
  if (key < 0) return err<string>("sin content");
  const colon: number = json.indexOf(":", key + 9);
  if (colon < 0) return err<string>("sin content");
  let i: number = colon + 1;
  while (i < json.length && (json.charCodeAt(i) == 32 || json.charCodeAt(i) == 10)) i++;
  if (i >= json.length || json.charCodeAt(i) != 34) return err<string>("content no es un texto");
  i++;
  let out: string = "";
  let run: number = i;
  while (i < json.length) {
    const c: number = json.charCodeAt(i);
    if (c == 34) return ok(out + json.substring(run, i));
    if (c != 92) { i++; continue; }
    out = out + json.substring(run, i);
    if (i + 1 >= json.length) break;
    const e: number = json.charCodeAt(i + 1);
    i = i + 2;
    if (e == 110) out = out + "\n";
    else if (e == 116) out = out + "\t";
    else if (e == 114) out = out + "\r";
    else if (e == 98) out = out + String.fromCharCode(8);
    else if (e == 102) out = out + String.fromCharCode(12);
    else if (e == 117) {
      if (i + 4 > json.length) break;
      let cp: number = parseInt(json.substring(i, i + 4), 16);
      i = i + 4;
      if (cp >= 55296 && cp < 56320 && json.substring(i, i + 2) == "\\u" && i + 6 <= json.length) {
        const low: number = parseInt(json.substring(i + 2, i + 6), 16);
        cp = 65536 + (cp - 55296) * 1024 + (low - 56320);
        i = i + 6;
      }
      out = out + String.fromCodePoint(cp);
    } else out = out + json.substring(i - 1, i);  // \" \\ \/
    run = i;
  }
  return err<string>("content sin cerrar");
}

// Valor entre comillas para un fichero de configuración de curl.
function curlString(s: string): string {
  let out: string = "\"";
  let run: number = 0;
  for (let i = 0; i < s.length; i++) {
    const c: number = s.charCodeAt(i);
    let escaped: string = "";
    if (c == 34) escaped = "\\\"";
    else if (c == 92) escaped = "\\\\";
    else if (c == 10) escaped = "\\n";
    else if (c == 13) escaped = "\\r";
    else if (c == 9) escaped = "\\t";
    if (escaped.length > 0) {
      out = out + s.substring(run, i) + escaped;
      run = i + 1;
    }
  }
  return out + s.substring(run) + "\"";
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service != "llm") return err<string>("servicio desconocido: " + service);
  const key: string = process.env["DEEPSEEK_API_KEY"] ?? "";
  if (key.length == 0) return err<string>("falta la variable de entorno DEEPSEEK_API_KEY");
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const roles: string[] = parsed.value().roles;
  const contents: string[] = parsed.value().contents;
  if (roles.length == 0) return err<string>("transcripción vacía");

  const protocol: string = "Para usar una herramienta responde SOLO con una línea: CALL <herramienta> <argumento>. Recibirás el resultado y podrás seguir. Cuando tengas la respuesta final, responde con texto normal.";
  let messages: string = "";
  let hasSystem: boolean = false;
  for (let i = 0; i < roles.length; i++) {
    let role: string = roles[i];
    let content: string = contents[i];
    if (role == "system") { content = content + "\n\n" + protocol; hasSystem = true; }
    if (role == "tool") { role = "user"; content = "Resultado de la herramienta:\n" + content; }
    if (messages.length > 0) messages = messages + ",";
    messages = messages + "{\"role\":" + jsonString(role) + ",\"content\":" + jsonString(content) + "}";
  }
  if (hasSystem == false) messages = "{\"role\":\"system\",\"content\":" + jsonString(protocol) + "}," + messages;
  const body: string = "{\"model\":" + jsonString(model) + ",\"stream\":false,\"messages\":[" + messages + "]}";

  let config: string = "silent\nshow-error\nmax-time = 120\n";
  config = config + "url = " + curlString(baseUrl + "/chat/completions") + "\n";
  config = config + "header = " + curlString("Authorization: Bearer " + key) + "\n";
  config = config + "header = \"Content-Type: application/json\"\n";
  config = config + "data-binary = " + curlString(body) + "\n";
  const run = spawnSync("curl", ["-K", "-"], { input: config });
  if (run.error !== undefined) return err<string>("no se puede ejecutar curl: " + run.error.message);
  const output: string = run.stdout.length > 0 ? run.stdout : run.stderr;

  const content = messageContent(output);
  if (content.isOk() == false) return err<string>("respuesta sin contenido: " + output.substring(0, 300));
  const text: string = content.value();
  if (text.startsWith("CALL ")) {
    const eol: number = text.indexOf("\n");
    const line: string = eol < 0 ? text.substring(5) : text.substring(5, eol);
    const space: number = line.indexOf(" ");
    const tool: string = space < 0 ? line : line.substring(0, space);
    const argument: string = space < 0 ? "" : line.substring(space + 1);
    return ok("tool\n" + tool + "\n" + argument);
  }
  return ok("text\n" + text);
}

