// Plugin de modelo en streaming para APIs compatibles con /chat/completions
// (DeepSeek, OpenAI, OpenRouter, Ollama…). No ejecuta nada: el núcleo lanza
// curl y este plugin traduce la petición y la respuesta.
//
//   llm:request  transcripción -> configuración de curl (-K -)
//                roles: system, user, assistant, call ("id\nnombre\njson"),
//                       reasoning (antes de su assistant), tool ("id\nresultado"), tools (definiciones separadas por comas)
//   llm:event    una línea de la respuesta ("data: …", o "http: <estado> <retry-after>" al final)
//                -> registros text / reasoning / call / usage / done / error,
//                   status ("<estado> <segundos>"), finish (por qué terminó) y
//                   retry (fallo pasajero del proveedor)
//   llm:model    "" -> modelo actual; "<nombre>" lo cambia
//   llm:secrets  "" -> variables de entorno con claves, separadas por comas (bash no las ve)
//
// Opciones: llm_model (obligatoria), llm_base_url, llm_key_env (variable con la
// clave, DEEPSEEK_API_KEY por defecto; "none" para servidores sin clave),
// llm_thinking ("off" pide a DeepSeek que no razone; por defecto no se envía).
//
// Variables de entorno: con OPENAI_BASE_URL definida mandan sobre las opciones:
// URL = OPENAI_BASE_URL, clave = OPENAI_API_KEY (puede faltar en servidores
// locales) y modelo = OPENAI_MODEL (obligatoria). La clave de otro proveedor
// configurado en el .conf no se envía nunca a esa URL.
//
// DeepSeek razona por defecto y, con herramientas, rechaza (400) la petición si
// no se le devuelve el reasoning_content de sus turnos anteriores.
import process from "estatic:process";
import JSON from "estatic:json";
import { jsonEscape, jsonObjectGet, jsonArrayGet, jsonArrayLength, jsonAsString, jsonAsNumber, jsonIsArray, jsonIsString, jsonIsNumber, jsonIsObject } from "estatic:json";
import { option, parseTranscript, record } from "../common";

let model: string = "";
let baseUrl: string = "https://api.deepseek.com";
let keyEnv: string = "DEEPSEEK_API_KEY";
let thinking: string = "";
// La variable del .conf, aunque manden las de OPENAI_*.
let configKeyEnv: string = "";

@dlexport("plugin_info") function info(): string { return "llm-openai\nllm:request,llm:event,llm:model,llm:secrets\nllm: chat/completions en streaming"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  model = option(options, "llm_model", "");
  const url: string = option(options, "llm_base_url", "");
  if (url.length > 0) baseUrl = url;
  const env: string = option(options, "llm_key_env", "");
  if (env.length > 0) keyEnv = env;
  configKeyEnv = keyEnv;
  thinking = option(options, "llm_thinking", "");
  const envUrl: string = process.env["OPENAI_BASE_URL"] ?? "";
  if (envUrl.length > 0) {
    baseUrl = envUrl;
    keyEnv = (process.env["OPENAI_API_KEY"] ?? "").length > 0 ? "OPENAI_API_KEY" : "none";
    model = process.env["OPENAI_MODEL"] ?? "";
    thinking = "";
    if (model.length == 0) return err<string>("con OPENAI_BASE_URL hace falta OPENAI_MODEL");
  }
  if (model.length == 0) return err<string>("falta la opción llm_model");
  while (baseUrl.endsWith("/")) baseUrl = baseUrl.substring(0, baseUrl.length - 1);
  return ok("");
}

function quoted(s: string): string { return "\"" + jsonEscape(s) + "\""; }

// Valor entre comillas para un fichero de configuración de curl.
function curlString(s: string): string {
  return "\"" + s.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"").replaceAll("\n", "\\n").replaceAll("\r", "\\r").replaceAll("\t", "\\t") + "\"";
}

function request(payload: string): Result<string> {
  let key: string = "";
  if (keyEnv != "none") {
    key = process.env[keyEnv] ?? "";
    if (key.length == 0) return err<string>("falta la variable de entorno " + keyEnv);
  }
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const roles: string[] = parsed.value().roles;
  const contents: string[] = parsed.value().contents;

  const messages: string[] = [];
  let tools: string = "";
  let reasoning: string = "";
  let i: number = 0;
  while (i < roles.length) {
    const role: string = roles[i];
    const content: string = contents[i];
    if (role == "reasoning") {
      reasoning = content;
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
  config = config + "write-out = " + curlString("\nhttp: %{http_code} %header{retry-after}\n") + "\n";
  config = config + "data-binary = " + curlString(body) + "\n";
  return ok(config);
}

function textOf(value: constRef<JsonValue>): string { return jsonIsString(value) ? jsonAsString(value) : ""; }
function intOf(value: constRef<JsonValue>): number { return jsonIsNumber(value) ? jsonAsNumber(value) : 0; }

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
  if (line.startsWith("http:")) {
    const parts: string[] = line.substring(5).trim().split(" ");
    return ok(record("status", numberToString(seconds(parts[0])) + " " + numberToString(parts.length > 1 ? seconds(parts[1]) : 0)));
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
    if (payload.length > 0) model = payload;
    return ok(model);
  }
  if (service == "llm:secrets") return ok(configKeyEnv == "none" ? "OPENAI_API_KEY" : configKeyEnv + ",OPENAI_API_KEY");
  return err<string>("servicio desconocido: " + service);
}
