// El bucle  modelo -> herramientas -> modelo, sin bloquear: cada paso termina
// en una función que arranca el siguiente.
import { signal } from "easy-tui/tui";
import { parseInt } from "estatic:number";
import { parseTranscript, record, cleanUtf8, charStart } from "../common";
import { addEntry, appendToLast, dropLast, pushRecord, transcript, newSession, clearScreen } from "./state";
import { callService, toolDefinitions, needsConfirmation, stepLimit, hiddenVariables } from "./registry";
import { runProcess, cancelProcess } from "./proc";
import { draft } from "./ui";
import { beginRequest, endRequest, noteUsage, noteQuota, emptyContext, resetUsage } from "./usage";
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

let steps: number = 0;
let compacting: boolean = false;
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
let startedAt: number = 0;
let retries: number = 0;
let waitId: number = 0;         // invalida la espera en marcha al cancelar
let callIds: string[] = [];
let callNames: string[] = [];
let callArgs: string[] = [];
let callPos: number = 0;
let cutCall: number = -1;       // la llamada que llegó a medias
let allowed: string[] = [];
let toolOutput: string = "";

const maxToolText: number = 30000;
const maxRetries: number = 4;
const maxRetryWait: number = 60;

export function setSystemPrompt(text: string): void { systemPrompt = text; }

function setIdle(): void {
  compacting = false;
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
  cutCall = -1;
  callIds = [];
  callNames = [];
  callArgs = [];
  callPos = 0;
}

function handleLine(line: string): void {
  if (line.startsWith("data:") == false && line.startsWith("http:") == false && line.startsWith("quota:") == false) {
    if (otherText.length < 2000) otherText = otherText + line;
    return;
  }
  const events = callService("llm:event", line);
  if (events.isOk() == false) { failure = events.error(); return; }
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
      if (compacting == false) appendToLast(value);
    } else if (kind == "reasoning") {
      reasoning = reasoning + value;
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
  sendRequest();
}

function sendRequest(): void {
  resetReply();
  beginRequest();
  startedAt = Date.now();
  let payload: string = transcript();
  if (compacting) {
    payload = payload + record("user", "Resume esta conversación para continuarla después: objetivo, decisiones, ficheros tocados y lo que falta. Solo el resumen.");
  } else {
    payload = payload + record("tools", toolDefinitions());
  }
  const request = callService("llm:request", payload);
  if (request.isOk() == false) {
    addEntry("error", request.error());
    setIdle();
    return;
  }
  phase.set("model");
  runProcess("curl", ["-K", "-"], request.value(), 660, onModelChunk, onModelDone);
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
}

// Atiende el primer mensaje que se escribió mientras trabajaba.
function nextQueued(): void {
  if (queue.peek().length == 0) { setIdle(); return; }
  userMessage(takeQueued());
  startModel();
}

function onModelDone(code: number, errors: string, timedOut: boolean): void {
  if (lineBuffer.length > 0) handleLine(lineBuffer.trim());
  lineBuffer = "";
  endRequest();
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
  if (failure.length > 0) {
    addEntry("error", failure);
    if (answer.length > 0 && compacting == false) keepAnswer();
    returnQueue();
    setIdle();
    return;
  }
  if (compacting) {
    newSession(systemPrompt);
    clearScreen();
    pushRecord("user", "Resumen de la conversación anterior:\n" + answer);
    addEntry("info", "conversación compactada");
    addEntry("assistant", answer);
    emptyContext();
    compacting = false;
    nextQueued();
    return;
  }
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

function finishCall(result: string): void {
  let text: string = result.replaceAll(String.fromCharCode(0), "");
  if (text.length > maxToolText) text = "[recortado; se muestra el final]\n" + text.substring(charStart(text, text.length - maxToolText));
  text = cleanUtf8(text);
  pushRecord("tool", callIds[callPos] + "\n" + text);
  addEntry("result", text);
  callPos = callPos + 1;
}

function onToolOutput(chunk: string): void {
  toolOutput = toolOutput + chunk;
  if (toolOutput.length > 2 * maxToolText) toolOutput = toolOutput.substring(toolOutput.length - maxToolText - 1);
}

function onToolDone(code: number, errors: string, timedOut: boolean): void {
  let result: string = toolOutput + errors;
  if (timedOut) result = result + "\n[cortado: superó el tiempo máximo]";
  else if (code != 0) result = result + `\n[código de salida ${code}]`;
  if (result.length == 0) result = "(sin salida)";
  finishCall(result);
  nextCall();
}

function runShell(command: string, seconds: number, onDone: (code: number, errors: string, timedOut: boolean) => void): void {
  const argv: string[] = [];
  for (const name of hiddenVariables()) { argv.push("-u"); argv.push(name); }
  for (const part of ["/bin/sh", "-c", "exec 2>&1\n" + command]) argv.push(part);
  runProcess("env", argv, "", seconds, onToolOutput, onDone);
}

// Ejecuta la llamada actual. Devuelve false si queda un proceso en marcha.
function execute(): boolean {
  const name: string = callNames[callPos];
  const done = callService("tool:" + name, callArgs[callPos]);
  if (done.isOk() == false) { finishCall("error: " + done.error()); return true; }
  const reply: string = done.value();
  if (reply.startsWith("done\n")) { finishCall(reply.substring(5)); return true; }
  if (reply.startsWith("exec\n")) {
    const rest: string = reply.substring(5);
    const eol: number = rest.indexOf("\n");
    toolOutput = "";
    phase.set("tool");
    runShell(rest.substring(eol + 1), parseInt(rest.substring(0, eol)), onToolDone);
    return false;
  }
  finishCall("error: respuesta del plugin no reconocida");
  return true;
}

function showCall(): void { addEntry("tool", `${callNames[callPos]} ${callArgs[callPos]}`); }

function describeCall(): void {
  pendingCall.set({ tool: callNames[callPos], args: callArgs[callPos] });
}

function mustAsk(): boolean {
  return needsConfirmation(callNames[callPos]) && allowed.includes(callNames[callPos]) == false;
}

function nextCall(): void {
  while (callPos < callIds.length) {
    describeCall();
    if (callPos == cutCall) {
      showCall();
      finishCall("error: la llamada llegó incompleta (límite de tokens) y no se ha ejecutado; repítela en partes más pequeñas");
      continue;
    }
    if (mustAsk()) { phase.set("confirm"); return; }   // se ve en la pregunta
    showCall();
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
  toolOutput = "";
  pendingCall.set({ tool: label, args: "" });
  phase.set("command");
  runShell(command, seconds, (code: number, errors: string, timedOut: boolean): void => {
    const output: string = toolOutput + errors + (timedOut ? "\n[cortado: superó el tiempo máximo]" : "");
    setIdle();
    const done = taskDone;
    done(timedOut && code == 0 ? 124 : code, cleanUtf8(output), false);
    if (phase.peek() == "idle") nextQueued();
  });
}

export function submit(text: string, files: Attachment[]): void {
  const message: Message = { text: text, files: files };
  if (phase.peek() != "idle") { queue.set([...queue.peek(), message]); return; }
  userMessage(message);
  startModel();
}

// Respuesta a "¿ejecutar?": "y" sí, "a" siempre en esta sesión, "n" no.
export function answerConfirmation(choice: string): void {
  if (phase.peek() != "confirm") return;
  showCall();
  if (choice == "n") {
    finishCall("el usuario no ha permitido ejecutarlo");
    nextCall();
    return;
  }
  if (choice == "a") allowed.push(callNames[callPos]);
  if (execute()) nextCall();
}

// Cancela lo que esté en marcha; lo que quedaba en cola vuelve a la entrada.
export function abort(): void {
  if (phase.peek() == "idle") return;
  waitId = waitId + 1;
  cancelProcess();
  if (phase.peek() == "command") { const done = taskDone; done(-1, "", true); }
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

export function compact(): void {
  if (phase.peek() != "idle") return;
  compacting = true;
  steps = 0;
  addEntry("info", "compactando…");
  startModel();
}

export function reset(): void {
  if (phase.peek() != "idle") return;
  allowed = [];
  resetUsage();
  newSession(systemPrompt);
  clearScreen();
}
