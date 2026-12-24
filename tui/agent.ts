// El bucle  modelo -> herramientas -> modelo, sin bloquear: cada paso termina
// en una función que arranca el siguiente.
import { signal } from "easy-ui/ui";
import { parseInt } from "estatic:number";
import { parseTranscript, record, cleanUtf8 } from "../common";
import process from "estatic:process";
import { Entry, entries, addEntry, appendToLast, dropLast, pushRecord, transcript, transcriptUntil, historyBytes, historyLength, splitPoint, replaceHistory, newSession, clearScreen, resumeFile, resumedUsage } from "./state";
import { callService, toolDefinitions, needsConfirmation, stepLimit, hiddenVariables, modelPath, hasService, contextLimit, compactAt } from "./registry";
import { runProcess, cancelProcess, watchErrors } from "./proc";
import { beginTask, endTask, readStep } from "./task";
import { draft } from "./ui";
import { Verdict, checkTool, filterResult, checkCompact, wrapShell, cleanFile, tellDone } from "./hooks";
import { report } from "./progress";
import { beginOutput, addOutput, endOutput, shorten, setReview } from "./output";
import { subagentArgs, workerVariable, beginSubagent, readSubagent, endSubagent } from "./subagent";
import { closeSubagent, clearSubagents } from "./subagents";
import { spent, beginRequest, endRequest, noteUsage, noteQuota, emptyContext, resetUsage, restoreUsage } from "./usage";
import { Attachment, Message, attached } from "./attachments";

export interface PendingCall { tool: string; args: string; }
const noCall: PendingCall = { tool: "", args: "" };
const noMessages: Message[] = [];

// Lo que enseña la pantalla va en señales: cada componente sigue solo lo que lee.
/** idle | command (orden de un plugin) | model | wait (espera para reintentar) | confirm | tool */
export const phase = signal<string>("idle");
/** Lo escrito mientras trabajaba. */
export const queue = signal<Message[]>(noMessages);
/** La llamada por la que se pregunta o que se está ejecutando. */
export const pendingCall = signal<PendingCall>(noCall);
/** Qué reintento viene y cuándo. */
export const retryNote = signal<string>("");

/** Por qué se pregunta ("" si es lo normal) y qué reglas lo permitirían siempre, una por línea. */
export const askReason = signal<string>("");
export const offer = signal<string>("");
/** Cuál es la pregunta de ahora. Cada respuesta dice a cuál contesta. */
export const question = signal<number>(0);
/** Se está resumiendo la conversación. */
export const summarizing = signal(false);

let steps: number = 0;
let compacting: boolean = false;
// Compactación: lo que se conserva empieza en `split`. La automática sigue después con
// lo que estaba haciendo.
let split: number = 0;
let instructions: string = "";
let automatic: boolean = false;
let light: boolean = false;          // segundo intento, con los resultados recortados
let overflowed: boolean = false;     // ya se compactó porque la petición no cabía
let compactFailures: number = 0;
let sinceCompact: number = 1000;     // peticiones desde la última
let bytesAtRequest: number = -1;
// Nadie puede contestar (-p, --yes).
let unattended: boolean = false;
let systemPrompt: string = "";

// Respuesta en curso.
let lineBuffer: string = "";
let answer: string = "";
let reasoning: string = "";
let otherText: string = "";
let failure: string = "";
let sawDone: boolean = false;
let finishReason: string = "";
let httpStatus: number = 0;
let retryAfter: number = 0;
let busy: boolean = false;      // el proveedor dice que es pasajero
let again: boolean = false;     // el plugin necesitaba un paso previo (renovar su sesión): se repite ya
let repeats: number = 0;
let startedAt: number = 0;
let retries: number = 0;
let waitId: number = 0;         // invalida la espera en marcha al cancelar
let callIds: string[] = [];
let callNames: string[] = [];
let callArgs: string[] = [];
let callPos: number = 0;
let cutCall: number = -1;       // la llamada que llegó a medias
let allowed: string[] = [];

const maxCompactFailures: number = 3;
const maxRetries: number = 4;
const maxRepeats: number = 20;
const maxRetryWait: number = 60;

export function setSystemPrompt(text: string): void { systemPrompt = text; }
export function setUnattended(): void { unattended = true; }

function setCompacting(on: boolean): void {
  compacting = on;
  summarizing.set(on);
}

function setIdle(): void {
  setCompacting(false);
  phase.set("idle");
}

function resetReply(): void {
  lineBuffer = "";
  answer = "";
  reasoning = "";
  otherText = "";
  failure = "";
  sawDone = false;
  finishReason = "";
  httpStatus = 0;
  retryAfter = 0;
  busy = false;
  again = false;
  cutCall = -1;
  callIds = [];
  callNames = [];
  callArgs = [];
  callPos = 0;
}

function handleLine(line: string): void {
  if (line.length == 0) return;
  const events = callService("llm:event", line);
  if (events.isOk() == false) { failure = events.error(); return; }
  if (events.value().length == 0) {
    // Lo que el plugin no entiende suele ser el motivo de un fallo.
    const known: boolean = line.startsWith("data:") || line.startsWith("http:") || line.startsWith("quota:");
    if (known == false && otherText.length < 2000) otherText = otherText + line;
    return;
  }
  const parsed = parseTranscript(events.value());
  if (parsed.isOk() == false) return;
  const kinds: string[] = parsed.value().roles;
  const values: string[] = parsed.value().contents;
  for (let i = 0; i < kinds.length; i++) {
    const kind: string = kinds[i];
    const value: string = values[i];
    if (kind == "text") {
      if (answer.length == 0 && compacting == false) addEntry("assistant", "");
      answer = answer + value;
      if (compacting == false) { appendToLast(value); report("text", value); }
    } else if (kind == "reasoning") {
      reasoning = reasoning + value;
      if (compacting == false) report("reasoning", value);
    } else if (kind == "call") {
      const parts: string[] = value.split("\n");
      const index: number = parseInt(parts[0]);
      while (callIds.length <= index) { callIds.push(""); callNames.push(""); callArgs.push(""); }
      if (parts[1].length > 0) callIds[index] = parts[1];
      if (parts[2].length > 0) callNames[index] = parts[2];
      callArgs[index] = callArgs[index] + parts.slice(3).join("\n");
    } else if (kind == "usage") {
      noteUsage(value);
    } else if (kind == "quota") {
      noteQuota(value);
    } else if (kind == "error") {
      failure = value;
    } else if (kind == "status") {
      const numbers: string[] = value.split(" ");
      httpStatus = parseInt(numbers[0]);
      retryAfter = parseInt(numbers[1]);
    } else if (kind == "finish") {
      finishReason = value;
    } else if (kind == "notice") {
      addEntry("info", value);
    } else if (kind == "retry") {
      busy = true;
    } else if (kind == "again") {
      again = true;
    } else if (kind == "done") {
      sawDone = true;
    }
  }
}

function onModelChunk(chunk: string): void {
  lineBuffer = lineBuffer + chunk;
  let end: number = lineBuffer.indexOf("\n");
  while (end >= 0) {
    const line: string = lineBuffer.substring(0, end);
    lineBuffer = lineBuffer.substring(end + 1);
    handleLine(line.trim());
    end = lineBuffer.indexOf("\n");
  }
}

// El turno del asistente, con su razonamiento delante (la API lo exige de vuelta).
function keepAnswer(): void {
  if (reasoning.length > 0) pushRecord("reasoning", reasoning);
  pushRecord("assistant", answer);
}

function startModel(): void {
  if (steps >= stepLimit()) {
    addEntry("info", `límite de ${stepLimit()} pasos; escribe «sigue» para continuar`);
    setIdle();
    return;
  }
  steps = steps + 1;
  retries = 0;
  repeats = 0;
  if (tooFull() && startAutoCompact("")) return;
  sendRequest();
}

// Lo que ocupará la próxima petición, en tokens: lo que dijo el proveedor en la última
// más lo añadido después (unos 3 bytes por token, tirando por lo alto).
function estimate(): number {
  const known: number = spent.peek().context;
  if (known == 0) return historyBytes() / 3;
  return bytesAtRequest < 0 ? known : known + Math.max(0, historyBytes() - bytesAtRequest) / 3;
}

function tooFull(): boolean {
  const limit: number = contextLimit();
  return limit > 0 && compactAt() > 0 && compactFailures < maxCompactFailures && estimate() > limit * compactAt() / 100;
}

// Resume lo más antiguo y conserva los últimos turnos. Devuelve false si no se puede.
function startAutoCompact(reason: string): boolean {
  // Se conserva un 20 % del contexto; si el modelo ha dicho que no cabe, su límite de
  // verdad es menor y se conserva un 20 % de lo que hay.
  const room: number = reason.length > 0 ? historyBytes() : contextLimit() * 3;
  split = splitPoint(Math.max(6000, room / 5));
  if (split <= 1) return false;
  const checked = checkCompact("");
  if (checked.isOk() == false) {
    compactFailures = maxCompactFailures;
    addEntry("info", "no se compacta: " + checked.error());
    return false;
  }
  // Si hay que compactar cada dos por tres, lo conservado ya llena el contexto.
  if (sinceCompact < 3) compactFailures = compactFailures + 1;
  instructions = checked.value();
  automatic = true;
  light = reason.length > 0;
  setCompacting(true);
  addEntry("info", reason.length > 0 ? reason : `contexto al ${Math.round(100 * estimate() / contextLimit())} %: compactando lo más antiguo…`);
  sendRequest();
  return true;
}

// La compactación automática no salió: se sigue sin ella, y a la tercera se deja.
function giveUpCompact(why: string): void {
  compactFailures = compactFailures + 1;
  addEntry("info", `no se ha podido compactar (${why})` + (compactFailures >= maxCompactFailures ? "; no se vuelve a intentar solo: usa /compact o /new" : ""));
  setCompacting(false);
  retries = 0;
  sendRequest();
}

function sendRequest(): void {
  resetReply();
  beginRequest();
  startedAt = Date.now();
  // Las herramientas van también al resumir: sin ellas cambia el principio de la petición
  // y se pierde la caché.
  let payload: string = compacting ? transcriptUntil(split, light) : transcript();
  if (compacting) {
    payload = payload + record("user", "Resume esta conversación para que otro pueda continuarla sin haberla leído: qué pide el usuario (con sus palabras si hay matices), decisiones tomadas y por qué, ficheros tocados y qué se cambió, órdenes y errores que importan, y lo que falta. No llames a herramientas. Responde solo con el resumen." + (instructions.length > 0 ? "\n" + instructions : ""));
  } else bytesAtRequest = historyBytes();
  payload = payload + record("tools", toolDefinitions());
  sinceCompact = sinceCompact + 1;
  const request = callService("llm:request", payload);
  if (request.isOk() == false) {
    addEntry("error", request.error());
    setIdle();
    return;
  }
  phase.set("model");
  // La mayoría pide un curl; "run\n<orden de shell>" es otro programa, que escribe líneas para llm:event.
  if (request.value().startsWith("run\n")) runProcess("env", [workerVariable(modelPath()), "/bin/sh", "-c", request.value().substring(4)], "", 660, onModelChunk, onModelDone);
  else runProcess("curl", ["-K", "-"], request.value(), 660, onModelChunk, onModelDone);
}

// ¿Es un fallo pasajero? Saturación, red o una respuesta que se cae a medias.
function canRetry(code: number): boolean {
  if (retries >= maxRetries || retryAfter > maxRetryWait) return false;
  if (busy || httpStatus == 408 || httpStatus == 429 || httpStatus >= 500) return true;
  if (httpStatus >= 400 || sawDone) return false;
  // 28 es tiempo agotado: se repite si no conectó, no si el modelo tardó minutos.
  if (code == 28) return Date.now() - startedAt < 60000;
  const network: number[] = [0, 5, 6, 7, 16, 18, 35, 52, 55, 56, 92];
  return network.includes(code);
}

function waitAndRetry(): void {
  retries = retries + 1;
  const seconds: number = Math.max(retryAfter, Math.pow(2, retries - 1));
  // Lo que llegó del intento fallido se quita: se va a repetir entero.
  if (answer.length > 0 && compacting == false) dropLast();
  resetReply();
  retryNote.set(`el modelo no responde; reintento ${retries} de ${maxRetries} en ${seconds} s`);
  report("retry", retryNote.peek());
  phase.set("wait");
  waitId = waitId + 1;
  const mine: number = waitId;
  setTimeout(() => { if (mine == waitId) sendRequest(); }, seconds * 1000);
}

// Devuelve a la entrada lo que quedaba en cola, delante de lo que se esté escribiendo.
function returnQueue(): void {
  const texts: string[] = queue.peek().map((m: Message): string => m.text);
  if (texts.length == 0) return;
  for (const m of queue.peek()) attached.set([...attached.peek(), ...m.files]);
  queue.set(noMessages);
  if (draft.peek().length > 0) texts.push(draft.peek());
  draft.set(texts.join(" "));
}

function takeQueued(): Message {
  const messages: Message[] = queue.peek();
  queue.set(messages.slice(1));
  return messages[0];
}

// Un mensaje del usuario: lo adjunto va delante en el historial (ver llm_openai.ts).
function userMessage(message: Message): void {
  addEntry("user", message.text);
  for (const file of message.files) {
    addEntry("attachment", file.name);
    pushRecord(file.kind, file.content);
  }
  pushRecord("user", message.text);
  steps = 0;
  overflowed = false;
}

// Atiende el primer mensaje que se escribió mientras trabajaba.
function nextQueued(): void {
  if (queue.peek().length == 0) { setIdle(); return; }
  userMessage(takeQueued());
  startModel();
}

// ¿El servidor la ha rechazado porque no cabe?
function isOverflow(): boolean {
  if (httpStatus == 413) return true;
  if (httpStatus != 400 && httpStatus != 422) return false;
  const text: string = failure.toLowerCase();
  return (text.includes("context") && (text.includes("length") || text.includes("window") || text.includes("exceed"))) || text.includes("too long") || text.includes("too many tokens") || text.includes("maximum context");
}

function onModelDone(code: number, errors: string, timedOut: boolean): void {
  if (lineBuffer.length > 0) handleLine(lineBuffer.trim());
  lineBuffer = "";
  endRequest();
  if (again && failure.length == 0 && repeats < maxRepeats) {
    repeats = repeats + 1;
    sendRequest();
    return;
  }
  // Algunos servidores no mandan [DONE], pero sí por qué terminaron.
  if (code == 0 && finishReason.length > 0) sawDone = true;
  // Un error que llega dentro de la respuesta es definitivo.
  const reported: boolean = failure.length > 0;
  if (failure.length == 0 && (code != 0 || busy || sawDone == false)) {
    failure = errors.trim();
    if (otherText.length > 0) failure = failure + " " + otherText;
    if (timedOut) failure = "el modelo no respondió a tiempo";
    if (failure.length == 0 && busy) failure = "el proveedor está saturado";
    if (failure.length == 0 && httpStatus >= 400) failure = `el servidor respondió ${httpStatus}`;
    if (failure.length == 0) failure = "la respuesta se cortó";
    failure = failure.trim();
  }
  if (failure.length > 0 && reported == false && timedOut == false && canRetry(code)) { waitAndRetry(); return; }
  if (failure.length == 0 && compacting && finishReason == "length") {
    failure = "el resumen se cortó por el límite de tokens; la conversación sigue como estaba";
  }
  if (compacting && failure.length == 0 && answer.trim().length == 0) failure = "el modelo no escribió el resumen";
  if (failure.length > 0 && compacting && httpStatus != 401 && httpStatus != 403 && code == 0) {
    const rejected: boolean = httpStatus == 400 || httpStatus == 413;
    if (rejected && light == false) { light = true; retries = 0; sendRequest(); return; }
    if (automatic) { giveUpCompact(failure); return; }
  }
  if (failure.length > 0 && compacting == false && overflowed == false && isOverflow()) {
    overflowed = true;
    if (startAutoCompact("la conversación no cabe en el modelo: compactando lo más antiguo…")) return;
  }
  if (failure.length > 0) {
    addEntry("error", failure);
    if (answer.length > 0 && compacting == false) keepAnswer();
    returnQueue();
    setIdle();
    return;
  }
  if (compacting) {
    const summary: string = answer;
    const resume: boolean = automatic;
    replaceHistory(systemPrompt, split, summary);
    if (resume == false) clearScreen();
    addEntry("info", "conversación compactada");
    if (resume == false) { addEntry("assistant", summary); compactFailures = 0; }
    emptyContext();
    bytesAtRequest = -1;
    sinceCompact = 0;
    setCompacting(false);
    retries = 0;
    if (resume) sendRequest(); else nextQueued();
    return;
  }
  overflowed = false;
  if (finishReason == "length" && callIds.length > 0) {
    // La última llamada llegó a medias: no se ejecuta ni se guarda su JSON roto.
    const last: number = callIds.length - 1;
    if (callNames[last].length == 0) { callIds.pop(); callNames.pop(); callArgs.pop(); }
    else { cutCall = last; callArgs[last] = "{}"; }
  }
  if (answer.length > 0 || callIds.length > 0) keepAnswer();
  for (let i = 0; i < callIds.length; i++) {
    if (callIds[i].length == 0) callIds[i] = `call_${Date.now()}_${i}`;
    pushRecord("call", `${callIds[i]}\n${callNames[i]}\n${callArgs[i]}`);
  }
  if (callIds.length == 0) {
    if (finishReason == "length") addEntry("info", "respuesta cortada por el límite de tokens; escribe «sigue» para continuar");
    if (finishReason == "content_filter") addEntry("info", "respuesta cortada por el filtro del proveedor");
    nextQueued();
    return;
  }
  nextCall();
}

// `whole`: no se acorta antes de los ganchos, porque uno lo quiere entero (las páginas de internet).
function finishCall(result: string, whole: boolean = false): void {
  let text: string = cleanUtf8((whole ? result : shorten(result)).replaceAll(String.fromCharCode(0), ""));
  text = shorten(filterResult(callNames[callPos], callArgs[callPos], text));
  pushRecord("tool", callIds[callPos] + "\n" + text);
  addEntry("result", text);
  tellDone(callNames[callPos], callArgs[callPos], how, text);
  how = "denied";
  callPos = callPos + 1;
}

setReview((path: string): boolean => cleanFile(callPos < callNames.length ? callNames[callPos] : "", path));
function onToolOutput(chunk: string): void { addOutput(chunk); }

function onToolDone(code: number, errors: string, timedOut: boolean): void {
  addOutput(errors);
  if (timedOut) addOutput("\n[cortado: superó el tiempo máximo]");
  else if (code != 0) addOutput(`\n[código de salida ${code}]`);
  const result: string = endOutput();
  if (byModel) {
    byModel = false;
    const told = callService("llm:tool", currentCall() + record("result", result));
    if (told.isOk() == false || told.value().length == 0) { if (executeTool()) nextCall(); return; }
    finishCall(told.value(), true);
  } else finishCall(result.length == 0 ? "(sin salida)" : result);
  nextCall();
}

function onAgentDone(code: number, errors: string, timedOut: boolean): void {
  finishCall(endSubagent(errors, timedOut));
  nextCall();
}

function runShell(outputs: string, command: string, seconds: number, onDone: (code: number, errors: string, timedOut: boolean) => void): void {
  const argv: string[] = [];
  for (const name of hiddenVariables()) { argv.push("-u"); argv.push(name); }
  for (const part of ["/bin/sh", "-c", outputs + "\n" + command]) argv.push(part);
  runProcess("env", argv, "", seconds, onToolOutput, onDone);
}

// Un plugin que propone el modelo. Lo recoge main.ts y lo lleva proposal.ts, que acaba
// llamando a finishTool.
let proposal: string = "";
export function takeProposal(): string {
  const taken: string = proposal;
  proposal = "";
  return taken;
}

// Termina la llamada en curso con este resultado y sigue con lo siguiente.
export function finishTool(result: string): void {
  finishCall(result);
  nextCall();
}

// Una orden de shell como parte de la llamada en curso.
export function runToolShell(command: string, seconds: number, onDone: (code: number, output: string) => void): void {
  beginOutput();
  runShell("exec 2>&1", command, seconds, (code: number, errors: string, timedOut: boolean): void => {
    onDone(timedOut && code == 0 ? 124 : code, endOutput() + errors + (timedOut ? "\n[cortado: superó el tiempo máximo]" : ""));
  });
}

function currentCall(): string { return record("tool", callNames[callPos]) + record("args", callArgs[callPos]); }

// Hay herramientas que el proveedor del modelo ya trae (su buscador). Si no puede, la hace el plugin de siempre.
let byModel: boolean = false;
function execute(): boolean {
  byModel = false;
  if (hasService("llm:tool") && hasService("tool:" + callNames[callPos])) {
    const asked = callService("llm:tool", currentCall());
    if (asked.isOk() && asked.value().startsWith("exec\n")) {
      const rest: string = asked.value().substring(5);
      const eol: number = rest.indexOf("\n");
      byModel = true;
      beginOutput();
      phase.set("tool");
      runShell("exec 2>&1", rest.substring(eol + 1), parseInt(rest.substring(0, eol)), onToolDone);
      return false;
    }
  }
  return executeTool();
}

// Ejecuta la llamada actual con su plugin. Devuelve false si queda un proceso en marcha.
function executeTool(): boolean {
  const name: string = callNames[callPos];
  const done = callService("tool:" + name, callArgs[callPos]);
  if (done.isOk() == false) { finishCall("error: " + done.error()); return true; }
  const reply: string = done.value();
  if (reply.startsWith("done\n")) { finishCall(reply.substring(5)); return true; }
  if (reply.startsWith("exec\n")) {
    const rest: string = reply.substring(5);
    const eol: number = rest.indexOf("\n");
    const wrapped = wrapShell(name, callArgs[callPos], how, rest.substring(eol + 1));
    if (wrapped.isOk() == false) { how = "denied"; finishCall("no permitido: " + wrapped.error()); return true; }
    beginOutput();
    phase.set("tool");
    runShell("exec 2>&1", wrapped.value(), parseInt(rest.substring(0, eol)), onToolDone);
    return false;
  }
  if (reply.startsWith("agent\n")) {
    beginSubagent(reply.substring(6));
    phase.set("tool");
    runProcess("env", subagentArgs(), reply.substring(6), 1800, readSubagent, onAgentDone);
    return false;
  }
  if (reply.startsWith("plugin\n")) {
    phase.set("tool");
    proposal = reply.substring(7);
    return false;
  }
  finishCall("error: respuesta del plugin no reconocida");
  return true;
}

function showCall(): void { addEntry("tool", `${callNames[callPos]} ${callArgs[callPos]}`); }

// Por qué se ejecuta la llamada actual: approved, allow, auto o denied (ver hooks.ts).
let how: string = "denied";

function describeCall(): void {
  pendingCall.set({ tool: callNames[callPos], args: callArgs[callPos] });
}

// Qué hacer con la llamada actual: "" ejecutarla, "ask" preguntar, o por qué no se puede.
// Los últimos mensajes de la persona. A un agente encargado le escribe el modelo.
function lastSaid(): string {
  if ((process.env["PRO_AGENT_CHILD"] ?? "").length > 0) return "";
  return entries.peek().filter((e: Entry): boolean => e.kind == "user").slice(-10).map((e: Entry): string => e.text.peek()).join("\n");
}

function decide(): string {
  const name: string = callNames[callPos];
  const verdict: Verdict = checkTool(name, callArgs[callPos], lastSaid());
  callArgs[callPos] = verdict.args;
  describeCall();
  how = verdict.decision == "auto" ? "auto" : "allow";
  if (verdict.decision == "allow") return "";
  // Sin nadie delante, lo automático es demasiado: hace falta una regla o --yes.
  if (verdict.decision == "auto" && unattended == false) return "";
  if (verdict.decision == "deny") return "no permitido: " + verdict.reason;
  const normal: boolean = (needsConfirmation(name) || verdict.decision == "confirm") && allowed.includes(name) == false;
  if (verdict.decision != "ask" && normal == false) return "";
  if (unattended) return "no permitido: " + (verdict.reason.length > 0 ? verdict.reason + " y " : "") + "nadie puede autorizarlo";
  askReason.set(verdict.reason);
  // Contra lo que se pregunta siempre no vale recordar nada.
  const rules = verdict.decision == "ask" ? ok<string, string>("") : hasService("permission:suggest") ? callService("permission:suggest", record("tool", name) + record("args", callArgs[callPos])) : ok<string, string>(name);
  offer.set(rules.isOk() ? rules.value() : "");
  return "ask";
}

// Recuerda lo que se ofreció, en la sesión o en el proyecto.
function remember(scope: string): void {
  if (hasService("permission:remember") == false) { allowed.push(callNames[callPos]); return; }
  const saved = callService("permission:remember", record("scope", scope) + record("rules", offer.peek()));
  if (saved.isOk() == false) addEntry("error", saved.error());
}

function nextCall(): void {
  while (callPos < callIds.length) {
    describeCall();
    if (callPos == cutCall) {
      showCall();
      finishCall("error: la llamada llegó incompleta (límite de tokens) y no se ha ejecutado; repítela en partes más pequeñas");
      continue;
    }
    const verdict: string = decide();
    if (verdict == "ask") { question.set(question.peek() + 1); phase.set("confirm"); return; }   // se ve en la pregunta
    showCall();
    if (verdict.length > 0) { how = "denied"; finishCall(verdict); continue; }
    if (execute() == false) return;
  }
  // Lo escrito mientras tanto entra antes de la siguiente respuesta.
  while (queue.peek().length > 0) userMessage(takeQueued());
  startModel();
}

let taskDone: (code: number, output: string, cancelled: boolean) => void = (code: number, output: string, cancelled: boolean): void => {};

// Ejecuta una orden de shell que no es del modelo (la pide una orden de un
// plugin). `onDone` puede enviar un mensaje o lanzar otra.
export function runTask(label: string, command: string, seconds: number, onDone: (code: number, output: string, cancelled: boolean) => void): void {
  taskDone = onDone;
  beginOutput();
  beginTask();
  pendingCall.set({ tool: label, args: "" });
  phase.set("command");
  // Por el descriptor 3 dice cómo va (ver task.ts).
  runShell("exec 3>&2 2>&1", command, seconds, (code: number, errors: string, timedOut: boolean): void => {
    const output: string = endOutput() + errors + (timedOut ? "\n[cortado: superó el tiempo máximo]" : "");
    endTask();
    setIdle();
    const done = taskDone;
    done(timedOut && code == 0 ? 124 : code, cleanUtf8(output), false);
    if (phase.peek() == "idle") nextQueued();
  });
  watchErrors(readStep);
}

// En la vuelta siguiente (por qué, en commands.ts).
export function submitSoon(text: string, files: Attachment[]): void { setTimeout(() => { submit(text, files); }, 0); }

export function submit(text: string, files: Attachment[]): void {
  const message: Message = { text: text, files: files };
  if (phase.peek() != "idle") { queue.set([...queue.peek(), message]); return; }
  userMessage(message);
  startModel();
}

// Respuesta a "¿ejecutar?": "y" sí, "a" siempre en esta sesión, "p" siempre en este proyecto, "n" no.
// `id` es la pregunta a la que contesta: si ya no es esa, no vale.
export function answerConfirmation(choice: string, id: number): void {
  if (phase.peek() != "confirm" || question.peek() != id) return;
  if ((choice == "a" || choice == "p") && offer.peek().length == 0) return;
  showCall();
  if (choice == "n") {
    how = "denied";
    finishCall("el usuario no ha permitido ejecutarlo");
    nextCall();
    return;
  }
  if (choice == "a") remember("session");
  if (choice == "p") remember("project");
  how = "approved";
  if (execute()) nextCall();
}

/** Cancela si se sigue preguntando lo mismo. */
export function cancelConfirmation(id: number): void { if (phase.peek() == "confirm" && question.peek() == id) abort(); }

// Cancela lo que esté en marcha; lo que quedaba en cola vuelve a la entrada.
export function abort(): void {
  if (phase.peek() == "idle") return;
  waitId = waitId + 1;
  proposal = "";
  cancelProcess();
  closeSubagent("cancelled");
  if (phase.peek() == "command") { endTask(); const done = taskDone; done(-1, "", true); }
  else if (phase.peek() == "model" || phase.peek() == "wait") {
    if (answer.length > 0 && compacting == false) keepAnswer();
  } else {
    if (phase.peek() == "confirm") showCall();
    while (callPos < callIds.length) {
      pushRecord("tool", callIds[callPos] + "\ncancelado por el usuario");
      callPos = callPos + 1;
    }
  }
  returnQueue();
  addEntry("info", "cancelado");
  setIdle();
}

// /compact: resume toda la conversación. `text` son instrucciones del usuario.
export function compact(text: string): void {
  if (phase.peek() != "idle") return;
  const checked = checkCompact(text);
  if (checked.isOk() == false) { addEntry("info", "no se compacta: " + checked.error()); return; }
  instructions = checked.value();
  split = historyLength();
  automatic = false;
  light = false;
  retries = 0;
  setCompacting(true);
  addEntry("info", "compactando…");
  sendRequest();
}

/** Deja la conversación y sigue otra guardada de este proyecto. */
export function resume(path: string): void {
  if (phase.peek() != "idle") return;
  reset();
  if (resumeFile(systemPrompt, path) == false) { addEntry("error", "no se puede recuperar " + path); return; }
  restoreUsage(resumedUsage());
  addEntry("info", "sesión recuperada");
}

export function reset(): void {
  if (phase.peek() != "idle") return;
  allowed = [];
  compactFailures = 0;
  bytesAtRequest = -1;
  resetUsage();
  newSession(systemPrompt);
  clearScreen();
  clearSubagents();
}
