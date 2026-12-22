// Otro plugin de modelo, para las pruebas: convive con llm-openai, responde con una orden en vez
// de con curl, pide un paso previo ("again") y su orden espera al navegador ("callback").
import { parseTranscript, record, shellQuote } from "pro-agent/common";

let model: string = "uno";
let ready: boolean = false;

@dlexport("plugin_info") function info(): string { return "eco2\nllm:request,llm:event,llm:model,llm:models,llm:context,worker:eco2,command:eco2\nllm: repite"; }

function request(payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  let last: string = "";
  for (let i = 0; i < parsed.value().roles.length; i++) { if (parsed.value().roles[i] == "user") last = parsed.value().contents[i]; }
  if (ready == false) return ok("run\necho previo");
  return ok("run\neval \"$PRO_AGENT_WORKER\" worker:eco2 " + shellQuote(last));
}

function event(line: string): string {
  if (line == "previo") { ready = true; return record("again", ""); }
  if (line.startsWith("dice ") == false) return "";
  return record("text", model + ": " + line.substring(5)) + record("done", "");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "llm:request") return request(payload);
  if (service == "llm:event") return ok(event(payload));
  if (service == "llm:model") { if (payload.length > 0) model = payload; return ok(model); }
  if (service == "llm:models") return ok("uno\tel primero\ndos\tel segundo");
  if (service == "llm:context") return ok("1000");
  if (service == "worker:eco2") { print("dice " + payload); return ok(""); }
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  if (parsed.value().roles.length == 1) return ok("callback\n" + parsed.value().contents[0] + "\n/vuelta\nesperando al navegador");
  return ok("done\nha traído " + parsed.value().contents[1]);
}
