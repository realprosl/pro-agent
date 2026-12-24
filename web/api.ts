// La API para otros programas. El núcleo solo la reparte: "/api/<nombre>/…" es del plugin que ofrezca api:<nombre>.
// Le llegan registros method, path, body, next, param y cómo está el agente; contesta status, body, media y next
// (ver easy-ui, «Una API») y lo que quiera que se haga (`act`).
//
// A quien ofrece state:<nombre> se le cuenta cada cambio del agente, con lo que ha salido al quedar libre.
import { ApiReply, ApiRequest } from "easy-ui/html";
import { parseInt } from "estatic:number";
import { parseTranscript, record } from "../common";
import { Answer, answerOf, failed, payloadOf } from "../api/bridge";
import { Entry, addEntry, entries } from "../tui/state";
import { abort, answerConfirmation, askReason, offer, pendingCall, phase, question, reset } from "../tui/agent";
import { callService, chosenModels, hasService, servicesOf } from "../tui/registry";
import { Outcome, outcomeOf } from "../tui/outcome";
import { perform } from "../tui/actions";

function now(): string {
  const asking: boolean = phase.peek() == "confirm";
  return record("phase", phase.peek()) + record("question", asking ? numberToString(question.peek()) : "") + record("tool", asking ? pendingCall.peek().tool : "")
    + record("args", asking ? pendingCall.peek().args : "") + record("reason", asking ? askReason.peek() : "") + record("rules", asking ? offer.peek() : "") + record("model", chosenModels().join(", "));
}

// Lo que pide el plugin: new (otra conversación), cancel, answer ("<pregunta>\n<y, n, a o p>") o lo de tui/actions.ts.
function act(records: string): void {
  const parsed = parseTranscript(records);
  if (parsed.isOk() == false) return;
  const kinds: string[] = parsed.value().roles;
  const values: string[] = parsed.value().contents;
  for (let i = 0; i < kinds.length; i++) {
    if (kinds[i] == "new") reset();
    else if (kinds[i] == "cancel") abort();
    else if (kinds[i] == "answer") { const eol: number = values[i].indexOf("\n"); answerConfirmation(values[i].substring(eol + 1), parseInt(values[i].substring(0, eol))); }
    else perform(record(kinds[i], values[i]));
  }
}

export function answerApi(request: ApiRequest): ApiReply {
  const service: string = "api:" + request.path.split("/")[2];
  if (hasService(service) == false) return failed(404, "no hay ningún plugin que atienda " + request.path);
  const called = callService(service, payloadOf(request) + now());
  if (called.isOk() == false) return failed(503, called.error());
  const answer: Answer = answerOf(called.value());
  // Después de contestar: lo que haga puede llevar un rato.
  if (answer.asks.length > 0) { const wanted: string = answer.asks; setTimeout(() => { act(wanted); }, 0); }
  return answer.reply;
}

// --- Los cambios ---

let told: string = "idle";
let toldQuestion: number = 0;
let mark: number = 0;          // lo último que había al quedar libre

function lastEntry(): number { const all: Entry[] = entries.peek(); return all.length == 0 ? 0 : all[all.length - 1].id; }

/** Se llama cada poco. */
export function tellState(): void {
  const state: string = phase.peek();
  // Algo que acaba nada más empezar no llega a verse trabajando.
  const quick: boolean = state == "idle" && told == "idle" && lastEntry() > mark && entries.peek().some((e: Entry): boolean => e.id > mark && e.kind == "user");
  if (state == told && question.peek() == toldQuestion && quick == false) { if (state == "idle") mark = lastEntry(); return; }
  told = state;
  toldQuestion = question.peek();
  let news: string = now();
  if (state == "idle") {
    const o: Outcome = outcomeOf(mark);
    news = news + record("finished", "") + record("answer", o.answer) + record("failure", o.failure) + (o.cancelled ? record("cancelled", "") : "");
    mark = lastEntry();
  }
  for (const name of servicesOf("state:")) {
    const called = callService("state:" + name, news);
    if (called.isOk() == false) { addEntry("error", called.error()); continue; }
    if (called.value().length > 0) act(called.value());
  }
}
