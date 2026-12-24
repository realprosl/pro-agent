// Entre la API de easy-ui y los registros con los que contestan los plugins.
import { ApiReply, ApiRequest, param } from "easy-ui/html";
import { jsonEscape } from "estatic:json";
import { parseInt } from "estatic:number";
import { parseTranscript, record } from "../common";

export function payloadOf(request: ApiRequest): string {
  const names: string[] = request.query.split("&").map((one: string): string => one.split("=")[0]).filter((one: string): boolean => one.length > 0);
  return record("method", request.method) + record("path", request.path) + record("body", request.body) + record("next", request.next)
    + names.map((name: string): string => record("param", name + "\n" + param(request.query, name))).join("");
}

export function failed(status: number, why: string): ApiReply { return { status: status, body: "{\"error\":\"" + jsonEscape(why) + "\"}\n" }; }

export interface Answer { reply: ApiReply; asks: string; }

/** Lo que contesta un plugin: la respuesta y, aparte, los registros de lo que quiere que se haga. */
export function answerOf(records: string): Answer {
  const parsed = parseTranscript(records);
  if (parsed.isOk() == false) return { reply: failed(503, "el plugin no devuelve registros"), asks: "" };
  const kinds: string[] = parsed.value().roles;
  const values: string[] = parsed.value().contents;
  let status: number = 200;
  let body: string = "";
  let media: string = "application/json";
  let next: string = "";
  let asks: string = "";
  for (let i = 0; i < kinds.length; i++) {
    if (kinds[i] == "status") status = parseInt(values[i]);
    else if (kinds[i] == "body") body = values[i];
    else if (kinds[i] == "media") media = values[i];
    else if (kinds[i] == "next") next = values[i];
    else asks = asks + record(kinds[i], values[i]);
  }
  return { reply: { status: status, body: body, media: media, next: next }, asks: asks };
}
