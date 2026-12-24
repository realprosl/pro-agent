// Plugin de modelo en streaming para APIs compatibles con /chat/completions
// (DeepSeek, OpenAI, OpenRouter, Ollama…). No ejecuta nada: el núcleo lanza
// curl y este plugin traduce la petición y la respuesta.
//
//   llm:request  transcripción -> configuración de curl (-K -)
//                roles: system, user, assistant, call ("id\nnombre\njson"),
//                       reasoning (antes de su assistant), tool ("id\nresultado"), tools (definiciones separadas por comas),
//                       image ("nombre\nmime\nruta") y file ("nombre\ntexto"), antes de su user
//   llm:event    una línea de la respuesta ("data: …", o "quota: …" y "http: <estado> <retry-after>" al final)
//                -> registros text / reasoning / call / usage / done / error,
//                   (usage: "<entrada> <salida>"),
//                   quota (suscripción: "ventana\nporcentaje usado\nrenovación en segundos Unix, 0 si no se sabe"),
//                   status ("<estado> <segundos>"), finish (por qué terminó) y
//                   retry (fallo pasajero del proveedor) y notice (aviso para el usuario)
//   llm:model    "" -> modelo actual; "<nombre>" lo cambia
//   llm:use      ajustes de un modelo ("clave=valor", uno por línea): model, url, key (variable de la
//                clave; si hay url y no key, sin clave), context y thinking. Lo que no diga es lo de la
//                configuración; "base=on" vuelve a ella -> el modelo
//   llm:context  "" -> tokens que admite el modelo
//   llm:tool     registros tool y args -> "exec\n…" si el proveedor puede hacer esa llamada con lo suyo (su buscador), o "";
//                con el registro result, lo que ha salido, o "" si no ha podido (la hace entonces el plugin de la herramienta)
//   llm:secrets  "" -> variables de entorno con claves, separadas por comas (bash no las ve)
//
// Opciones: llm_model (obligatoria), llm_base_url, llm_key_env (variable con la
// clave, DEEPSEEK_API_KEY por defecto; "none" para servidores sin clave),
// llm_context (tokens que admite, 128000 si no se dice),
// llm_web (buscador: "auto", el del proveedor si lo tiene; "off"; o "deepseek" u "openai" si llm_base_url
// es un intermediario que lo ofrece),
// llm_thinking ("off" pide a DeepSeek que no razone; por defecto no se envía).
//
// Variables de entorno: con OPENAI_BASE_URL definida mandan sobre las opciones:
// URL = OPENAI_BASE_URL, clave = OPENAI_API_KEY (puede faltar en servidores
// locales), modelo = OPENAI_MODEL (obligatoria) y contexto = OPENAI_CONTEXT (128000). La clave de otro proveedor
// configurado en el .conf no se envía nunca a esa URL.
//
// DeepSeek razona por defecto y, con herramientas, rechaza (400) la petición si
// no se le devuelve el reasoning_content de sus turnos anteriores.
import process from "estatic:process";
import JSON from "estatic:json";
import { mkdirSync, writeFileSync, rmSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { jsonEscape, jsonObjectGet, jsonArrayGet, jsonArrayLength, jsonAsString, jsonAsNumber, jsonIsArray, jsonIsString, jsonIsNumber, jsonIsObject } from "estatic:json";
import { parseFloat } from "estatic:number";
import { option, parseTranscript, record } from "../common";
import { ask, providerOf, told } from "../search/native";
import { keyValue } from "../keys";

let model: string = "";
let baseUrl: string = "https://api.deepseek.com";
let keyEnv: string = "DEEPSEEK_API_KEY";
let thinking: string = "";
let context: string = "128000";
let searcher: string = "auto";
// Lo que quedó al configurar, para volver a ello: modelo, url, clave, contexto y thinking.
let base: string[] = [];
// La variable del .conf, aunque manden las de OPENAI_*.
let configKeyEnv: string = "";

// Imágenes: van en base64 dentro del mensaje. Se guardan ya codificadas porque la
// conversación se envía entera cada vez.
let imagePaths: string[] = [];
let imageData: string[] = [];
let blind: boolean = false;         // el modelo ha rechazado una petición con imágenes
let sentImages: boolean = false;
let bodyFile: string = "";

@dlexport("plugin_info") function info(): string { return "llm-openai\nllm:request,llm:event,llm:model,llm:use,llm:context,llm:tool,llm:secrets\nllm: chat/completions en streaming"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  model = option(options, "llm_model", "");
  const url: string = option(options, "llm_base_url", "");
  if (url.length > 0) baseUrl = url;
  const env: string = option(options, "llm_key_env", "");
  if (env.length > 0) keyEnv = env;
  configKeyEnv = keyEnv;
  thinking = option(options, "llm_thinking", "");
  context = option(options, "llm_context", context);
  searcher = option(options, "llm_web", "auto");
  if (["auto", "off", "deepseek", "openai"].includes(searcher) == false) return err<string>("llm_web es auto, off, deepseek u openai");
  const envUrl: string = process.env["OPENAI_BASE_URL"] ?? "";
  if (envUrl.length > 0) {
    baseUrl = envUrl;
    keyEnv = (process.env["OPENAI_API_KEY"] ?? "").length > 0 ? "OPENAI_API_KEY" : "none";
    model = process.env["OPENAI_MODEL"] ?? "";
    thinking = "";
    if (searcher != "off") searcher = "auto";
    context = process.env["OPENAI_CONTEXT"] ?? "128000";
    if (model.length == 0) return err<string>("con OPENAI_BASE_URL hace falta OPENAI_MODEL");
  }
  if (model.length == 0) return err<string>("falta la opción llm_model");
  trimUrl();
  base = [model, baseUrl, keyEnv, context, thinking];
  return ok("");
}

function trimUrl(): void { while (baseUrl.endsWith("/")) baseUrl = baseUrl.substring(0, baseUrl.length - 1); }

function use(settings: string): string {
  const url: string = option(settings, "url", "");
  model = option(settings, "model", base[0]);
  baseUrl = url.length > 0 ? url : base[1];
  // Otro proveedor: la clave del de la configuración no se le manda.
  keyEnv = url.length > 0 ? option(settings, "key", "none") : base[2];
  context = option(settings, "context", url.length > 0 ? "128000" : base[3]);
  thinking = option(settings, "thinking", url.length > 0 ? "" : base[4]);
  blind = false;
  trimUrl();
  return model;
}

// Lo que se dice en llm_web vale para el proveedor de la configuración; en los demás se mira la dirección.
function webTool(payload: string): Result<string> {
  const provider: string = searcher == "off" ? "" : searcher != "auto" && baseUrl == base[1] ? searcher : providerOf(baseUrl);
  const parsed = parseTranscript(payload);
  if (provider.length == 0 || keyEnv == "none" || parsed.isOk() == false) return ok("");
  const values: string[] = parsed.value().contents;
  return ok(values.length > 2 ? told(provider, baseUrl, values[0], values[2]) : ask(provider, baseUrl, keyValue(keyEnv), values[0], values[1]));
}

function quoted(s: string): string { return "\"" + jsonEscape(s) + "\""; }

// Valor entre comillas para un fichero de configuración de curl.
function curlString(s: string): string {
  return "\"" + s.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"").replaceAll("\n", "\\n").replaceAll("\r", "\\r").replaceAll("\t", "\\t") + "\"";
}

function encoded(path: string): string {
  for (let i = 0; i < imagePaths.length; i++) { if (imagePaths[i] == path) return imageData[i]; }
  const r = spawnSync("/bin/sh", ["-c", "base64 < \"$1\" | tr -d '\\n'", "sh", path]);
  if (r.stdout.length == 0) return "";
  imagePaths.push(path);
  imageData.push(r.stdout);
  return r.stdout;
}

// El contenido de un mensaje del usuario: un texto o, si hay imágenes, una lista.
function userContent(text: string, files: string[], images: string[]): string {
  let full: string = "";
  for (const file of files) {
    const eol: number = file.indexOf("\n");
    full = full + "<archivo nombre=" + quoted(file.substring(0, eol)) + ">\n" + file.substring(eol + 1) + "\n</archivo>\n\n";
  }
  const parts: string[] = [];
  for (const image of images) {
    const fields: string[] = image.split("\n");
    const data: string = blind ? "" : encoded(fields[2]);
    if (data.length == 0) full = full + "[imagen «" + fields[0] + "» sin enviar: " + (blind ? "el modelo no admite imágenes" : "ya no está en el disco") + "]\n";
    else parts.push("{\"type\":\"image_url\",\"image_url\":{\"url\":\"data:" + fields[1] + ";base64," + data + "\"}}");
  }
  if (parts.length == 0) return quoted(full + text);
  sentImages = true;
  return "[{\"type\":\"text\",\"text\":" + quoted(full + text) + "}," + parts.join(",") + "]";
}

function forgetBody(): void {
  if (bodyFile.length > 0) rmSync(bodyFile);
  bodyFile = "";
}

function request(payload: string): Result<string> {
  let key: string = "";
  if (keyEnv != "none") {
    key = keyValue(keyEnv);
    if (key.length == 0) return err<string>("falta la variable de entorno " + keyEnv + " (o ponla aquí con /models key)");
  }
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const roles: string[] = parsed.value().roles;
  const contents: string[] = parsed.value().contents;

  const messages: string[] = [];
  let tools: string = "";
  let reasoning: string = "";
  let files: string[] = [];
  let images: string[] = [];
  sentImages = false;
  let i: number = 0;
  while (i < roles.length) {
    const role: string = roles[i];
    const content: string = contents[i];
    if (role == "reasoning") {
      reasoning = content;
      i = i + 1;
    } else if (role == "image" || role == "file") {
      if (role == "image") images.push(content); else files.push(content);
      i = i + 1;
    } else if (role == "user") {
      messages.push("{\"role\":\"user\",\"content\":" + userContent(content, files, images) + "}");
      files = [];
      images = [];
      i = i + 1;
    } else if (role == "tools") {
      tools = content;
      i = i + 1;
    } else if (role == "assistant" || role == "call") {
      // Un turno del asistente: su texto y las llamadas que le siguen.
      let text: string = "";
      if (role == "assistant") { text = content; i = i + 1; }
      const calls: string[] = [];
      while (i < roles.length && roles[i] == "call") {
        const parts: string[] = contents[i].split("\n");
        const args: string = parts.slice(2).join("\n");
        calls.push("{\"id\":" + quoted(parts[0]) + ",\"type\":\"function\",\"function\":{\"name\":" + quoted(parts[1]) + ",\"arguments\":" + quoted(args) + "}}");
        i = i + 1;
      }
      let message: string = "{\"role\":\"assistant\",\"content\":" + quoted(text);
      if (calls.length > 0) message = message + ",\"tool_calls\":[" + calls.join(",") + "]";
      if (reasoning.length > 0) message = message + ",\"reasoning_content\":" + quoted(reasoning);
      reasoning = "";
      messages.push(message + "}");
    } else if (role == "tool") {
      const eol: number = content.indexOf("\n");
      messages.push("{\"role\":\"tool\",\"tool_call_id\":" + quoted(content.substring(0, eol)) + ",\"content\":" + quoted(content.substring(eol + 1)) + "}");
      i = i + 1;
    } else {
      messages.push("{\"role\":" + quoted(role) + ",\"content\":" + quoted(content) + "}");
      i = i + 1;
    }
  }

  let body: string = "{\"model\":" + quoted(model) + ",\"stream\":true,\"stream_options\":{\"include_usage\":true},\"messages\":[" + messages.join(",") + "]";
  if (tools.length > 0) {
    const defs: string[] = [];
    for (const def of tools.split("\n")) defs.push("{\"type\":\"function\",\"function\":" + def + "}");
    body = body + ",\"tools\":[" + defs.join(",") + "]";
  }
  if (thinking == "off") body = body + ",\"thinking\":{\"type\":\"disabled\"}";
  body = body + "}";

  let config: string = "silent\nshow-error\nno-buffer\nconnect-timeout = 30\nmax-time = 600\n";
  config = config + "url = " + curlString(baseUrl + "/chat/completions") + "\n";
  if (key.length > 0) config = config + "header = " + curlString("Authorization: Bearer " + key) + "\n";
  config = config + "header = \"Content-Type: application/json\"\n";
  config = config + "write-out = " + curlString("\nquota: " + quotaHeaders + "\nhttp: %{http_code} %header{retry-after}\n") + "\n";
  forgetBody();
  if (sentImages) {
    // curl no admite líneas de más de 10 MB en su configuración: va en un fichero,
    // que se borra al terminar la respuesta.
    const folder: string = (process.env["HOME"] ?? "") + "/.pro-agent/tmp";
    mkdirSync(folder, { recursive: true });
    bodyFile = folder + "/body-" + numberToString(process.pid) + ".json";
    const saved = writeFileSync(bodyFile, body);
    if (saved.isOk() == false) return err<string>("no se puede escribir en " + folder);
    config = config + "data-binary = " + curlString("@" + bodyFile) + "\n";
  } else config = config + "data-binary = " + curlString(body) + "\n";
  return ok(config);
}

function textOf(value: constRef<JsonValue>): string { return jsonIsString(value) ? jsonAsString(value) : ""; }
function intOf(value: constRef<JsonValue>): number { return jsonIsNumber(value) ? jsonAsNumber(value) : 0; }

// Las cabeceras con las que algunos proveedores dicen cómo va la suscripción: ChatGPT
// (x-codex-*) y Claude (anthropic-ratelimit-unified-*). Las pone también un proxy que
// las reenvíe. Cada una llega como "clave=valor"; vacía si el servidor no la manda.
const quotaHeaders: string = [
  "p1=x-codex-primary-used-percent", "w1=x-codex-primary-window-minutes", "r1=x-codex-primary-reset-at", "a1=x-codex-primary-reset-after-seconds",
  "p2=x-codex-secondary-used-percent", "w2=x-codex-secondary-window-minutes", "r2=x-codex-secondary-reset-at", "a2=x-codex-secondary-reset-after-seconds",
  "u5=anthropic-ratelimit-unified-5h-utilization", "r5=anthropic-ratelimit-unified-5h-reset",
  "u7=anthropic-ratelimit-unified-7d-utilization", "r7=anthropic-ratelimit-unified-7d-reset"
].map((pair: string): string => pair.replace("=", "=%header{") + "}").join(" ");

// 300 -> "5h", 10080 -> "7d".
function windowName(minutes: number): string {
  if (minutes <= 0) return "límite";
  if (minutes % 1440 == 0) return numberToString(minutes / 1440) + "d";
  return minutes % 60 == 0 ? numberToString(minutes / 60) + "h" : numberToString(minutes) + "m";
}

function quota(name: string, percent: string, reset: number): string {
  if (percent.length == 0) return "";
  // Hay servidores que dan la hora en milisegundos.
  const at: number = reset > 100000000000 ? Math.floor(reset / 1000) : reset;
  return record("quota", name + "\n" + percent + "\n" + numberToString(at));
}

function quotas(text: string): string {
  const pairs: string[] = text.split(" ");
  // Un curl anterior a 7.84 deja "%header{…" tal cual.
  const get = (key: string): string => {
    for (const pair of pairs) { if (pair.startsWith(key + "=") && pair.includes("%") == false) return pair.substring(key.length + 1); }
    return "";
  };
  let out: string = "";
  for (const n of ["1", "2"]) {
    const after: string = get("a" + n);
    const at: number = get("r" + n).length > 0 ? seconds(get("r" + n)) : after.length > 0 ? Math.floor(Date.now() / 1000) + seconds(after) : 0;
    const used: string = get("p" + n);
    out = out + quota(windowName(seconds(get("w" + n))), used.length > 0 ? numberToString(Math.round(parseFloat(used))) : "", at);
  }
  for (const window of ["5", "7"]) {
    const used: string = get("u" + window);
    out = out + quota(window == "5" ? "5h" : "7d", used.length > 0 ? numberToString(Math.round(parseFloat(used) * 100)) : "", seconds(get("r" + window)));
  }
  return out;
}

// Segundos de un Retry-After; 0 si falta o es una fecha.
function seconds(text: string): number {
  let value: number = 0;
  for (let i = 0; i < text.length; i++) {
    const digit: number = text.charCodeAt(i) - 48;
    if (digit < 0 || digit > 9) return 0;
    value = value * 10 + digit;
  }
  return value;
}

function event(line: string): Result<string> {
  if (line.startsWith("quota:")) return ok(quotas(line.substring(6).trim()));
  if (line.startsWith("http:")) {
    const parts: string[] = line.substring(5).trim().split(" ");
    const status: number = seconds(parts[0]);
    let extra: string = "";
    forgetBody();
    if (sentImages && (status == 400 || status == 415 || status == 422)) {
      blind = true;
      extra = record("notice", "la API ha rechazado el mensaje con imágenes: se repite sin ellas (/model " + model + " vuelve a probar)") + record("retry", "");
    }
    return ok(extra + record("status", numberToString(status) + " " + numberToString(parts.length > 1 ? seconds(parts[1]) : 0)));
  }
  if (line.startsWith("data:") == false) return ok("");
  const data: string = line.substring(5).trim();
  if (data == "[DONE]") return ok(record("done", ""));
  const parsed = JSON.parse<JsonValue>(data);
  if (parsed.isOk() == false) return ok("");
  const root: JsonValue = parsed.value();
  if (jsonIsObject(root) == false) return ok("");
  let out: string = "";
  const failure: JsonValue = jsonObjectGet(root, "error");
  if (jsonIsObject(failure)) return ok(record("error", textOf(jsonObjectGet(failure, "message"))));
  const choices: JsonValue = jsonObjectGet(root, "choices");
  if (jsonIsArray(choices) && jsonArrayLength(choices) > 0) {
    const choice: JsonValue = jsonArrayGet(choices, 0);
    const reason: string = textOf(jsonObjectGet(choice, "finish_reason"));
    // DeepSeek corta así la respuesta cuando se queda sin recursos.
    if (reason == "insufficient_system_resource") out = out + record("retry", "");
    else if (reason.length > 0) out = out + record("finish", reason);
    const delta: JsonValue = jsonObjectGet(choice, "delta");
    if (jsonIsObject(delta)) {
      const thought: string = textOf(jsonObjectGet(delta, "reasoning_content"));
      if (thought.length > 0) out = out + record("reasoning", thought);
      const text: string = textOf(jsonObjectGet(delta, "content"));
      if (text.length > 0) out = out + record("text", text);
      const calls: JsonValue = jsonObjectGet(delta, "tool_calls");
      if (jsonIsArray(calls)) {
        for (let i = 0; i < jsonArrayLength(calls); i++) {
          const call: JsonValue = jsonArrayGet(calls, i);
          const fn: JsonValue = jsonObjectGet(call, "function");
          let name: string = "";
          let args: string = "";
          if (jsonIsObject(fn)) {
            name = textOf(jsonObjectGet(fn, "name"));
            args = textOf(jsonObjectGet(fn, "arguments"));
          }
          out = out + record("call", numberToString(intOf(jsonObjectGet(call, "index"))) + "\n" + textOf(jsonObjectGet(call, "id")) + "\n" + name + "\n" + args);
        }
      }
    }
  }
  const usage: JsonValue = jsonObjectGet(root, "usage");
  if (jsonIsObject(usage)) {
    out = out + record("usage", numberToString(intOf(jsonObjectGet(usage, "prompt_tokens"))) + " " + numberToString(intOf(jsonObjectGet(usage, "completion_tokens"))));
  }
  return ok(out);
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "llm:request") return request(payload);
  if (service == "llm:event") return event(payload);
  if (service == "llm:model") {
    if (payload.length > 0) { model = payload; blind = false; }
    return ok(model);
  }
  if (service == "llm:use") return ok(use(payload));
  if (service == "llm:context") return ok(context);
  if (service == "llm:tool") return webTool(payload);
  if (service == "llm:secrets") return ok(configKeyEnv == "none" ? "OPENAI_API_KEY" : configKeyEnv + ",OPENAI_API_KEY");
  return err<string>("servicio desconocido: " + service);
}
