// El buscador del propio proveedor del modelo, con la misma clave:
//   deepseek   POST /v1/tools/search y /v1/tools/fetch (https://api-docs.deepseek.com/guides/search)
//   openai     el modelo gpt-5-search-api de /chat/completions, que solo busca: las páginas las lee tool_web
// Lo usa un plugin de modelo en su servicio llm:tool. Donde no llega devuelve "", y la llamada la hace tool_web.
import { parseInt } from "estatic:number";
import JSON from "estatic:json";
import { jsonArrayGet, jsonArrayLength, jsonAsString, jsonEscape, jsonIsArray, jsonIsObject, jsonIsString, jsonObjectGet } from "estatic:json";
import { wholeNumber } from "../common";
import { field } from "../views";
import { Answer, foundBy, isResting, post, received, rest } from "./http";

/** De quién es una dirección de API: "deepseek", "openai" o "". */
export function providerOf(url: string): string {
  if (url == "https://api.deepseek.com" || url.startsWith("https://api.deepseek.com/")) return "deepseek";
  return url.startsWith("https://api.openai.com/") ? "openai" : "";
}

function quoted(text: string): string { return "\"" + jsonEscape(text) + "\""; }

export function ask(provider: string, url: string, key: string, tool: string, args: string): string {
  const searching: boolean = tool == "web_search";
  const what: string = searching ? field(args, "query").trim() : tool == "web_fetch" ? field(args, "url") : "";
  // Lo que sigue de una página ya leída lo tiene tool_web.
  if (what.length == 0 || key.length == 0 || isResting(url) || wholeNumber(field(args, "offset")) > 0) return "";
  const headers: string[] = ["Authorization: Bearer " + key];
  if (provider == "openai") {
    if (searching == false) return "";
    const asked = post("busca", url + "/chat/completions", headers, "{\"model\":\"gpt-5-search-api\",\"web_search_options\":{},\"messages\":[{\"role\":\"user\",\"content\":" + quoted(what) + "}]}", 120);
    return asked.isOk() ? asked.value() : "";
  }
  if (provider != "deepseek") return "";
  const root: string = url.endsWith("/v1") ? url : url + "/v1";
  const wanted: string = field(args, "results");
  const count: number = wanted.length == 0 ? 5 : Math.max(1, Math.min(10, parseInt(wanted)));
  const order = searching ? post("busca", root + "/tools/search", headers, "{\"query\":" + quoted(what) + ",\"count\":" + numberToString(count) + "}", 60)
    : post("busca", root + "/tools/fetch", headers, "{\"url\":" + quoted(what) + "}", 60);
  return order.isOk() ? order.value() : "";
}

function textAt(value: constRef<JsonValue>, name: string): string {
  if (jsonIsObject(value) == false) return "";
  const found: JsonValue = jsonObjectGet(value, name);
  return jsonIsString(found) ? jsonAsString(found) : "";
}

function deepseek(root: constRef<JsonValue>, tool: string): string {
  if (tool == "web_fetch") {
    const content: string = textAt(root, "content");
    return content.length == 0 ? "" : "# " + textAt(root, "title") + "\n\n" + content;
  }
  const list: JsonValue = jsonObjectGet(root, "results");
  if (jsonIsArray(list) == false) return "";
  const out: string[] = [];
  for (let i = 0; i < jsonArrayLength(list); i++) {
    const one: JsonValue = jsonArrayGet(list, i);
    const summary: string = textAt(one, "summary");
    const date: string = textAt(one, "date");
    out.push(textAt(one, "title") + "\n" + textAt(one, "url") + "\n" + (date.length > 0 ? date.substring(0, Math.min(10, date.length)) + "\n" : "") + (summary.length > 0 ? summary : textAt(one, "snippet")));
  }
  return out.length == 0 ? "(sin resultados)" : out.join("\n\n");
}

function openai(root: constRef<JsonValue>): string {
  const choices: JsonValue = jsonObjectGet(root, "choices");
  if (jsonIsArray(choices) == false || jsonArrayLength(choices) == 0) return "";
  const message: JsonValue = jsonObjectGet(jsonArrayGet(choices, 0), "message");
  const text: string = textAt(message, "content");
  if (text.length == 0) return "";
  const sources: string[] = [];
  const notes: JsonValue = jsonObjectGet(message, "annotations");
  if (jsonIsArray(notes)) {
    for (let i = 0; i < jsonArrayLength(notes); i++) {
      const cited: JsonValue = jsonObjectGet(jsonArrayGet(notes, i), "url_citation");
      const row: string = textAt(cited, "title") + " " + textAt(cited, "url");
      if (textAt(cited, "url").length > 0 && sources.includes(row) == false) sources.push(row);
    }
  }
  return text + (sources.length > 0 ? "\n\nFuentes:\n" + sources.join("\n") : "");
}

/** Lo encontrado, o "" si no ha podido (sin saldo, saturado, página que no abre…). */
export function told(provider: string, url: string, tool: string, result: string): string {
  const got: Answer = received(result);
  if (got.known == false) return "";
  if (got.status != "200") {
    // Con una página puede ser cosa de la página.
    if (tool != "web_fetch" || (got.status != "400" && got.status != "403" && got.status != "404")) rest(url, got);
    return "";
  }
  const parsed = JSON.parse<JsonValue>(got.body);
  if (parsed.isOk() == false) return "";
  const root: JsonValue = parsed.value();
  if (jsonIsObject(root) == false) return "";
  const text: string = provider == "deepseek" ? deepseek(root, tool) : openai(root);
  return text.length == 0 ? "" : foundBy(provider == "deepseek" ? "DeepSeek" : "OpenAI", text);
}
