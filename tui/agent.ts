// El bucle  modelo -> herramientas -> modelo, sin bloquear: cada paso termina
// en una función que arranca el siguiente.
import { signal } from "easy-tui/tui";
import { parseInt } from "estatic:number";
import { parseTranscript, record } from "../common";
import { addEntry, appendToLast, pushRecord, transcript, newSession, clearScreen } from "./state";
import { callService, toolDefinitions, needsConfirmation, stepLimit } from "./registry";
import { runProcess, cancelProcess } from "./proc";

export interface PendingCall { tool: string; args: string; }
const noCall: PendingCall = { tool: "", args: "" };
const noTexts: string[] = [];

// Lo que enseña la pantalla va en señales: cada componente sigue solo lo que lee.
/** idle | model | confirm | tool */
export const phase = signal<string>("idle");
/** Lo escrito mientras trabajaba. */
export const queue = signal<string[]>(noTexts);
/** La llamada por la que se pregunta o que se está ejecutando. */
export const pendingCall = signal<PendingCall>(noCall);
export const tokensIn = signal(0);
export const tokensOut = signal(0);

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
let callIds: string[] = [];
let callNames: string[] = [];
let callArgs: string[] = [];
let callPos: number = 0;
let allowed: string[] = [];
let toolOutput: string = "";

const maxToolText: number = 30000;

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
  callIds = [];
  callNames = [];
  callArgs = [];
  callPos = 0;
}

function handleLine(line: string): void {
  if (line.startsWith("data:") == false) {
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
      const counts: string[] = value.split(" ");
      tokensIn.set(parseInt(counts[0]));
      tokensOut.set(tokensOut.peek() + parseInt(counts[1]));
    } else if (kind == "error") {
      failure = value;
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
  resetReply();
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

function takeQueued(): string {
  const texts: string[] = queue.peek();
  queue.set(texts.slice(1));
  return texts[0];
}

// Atiende el primer mensaje que se escribió mientras trabajaba.
function nextQueued(): void {
  if (queue.peek().length == 0) { setIdle(); return; }
  const text: string = takeQueued();
  addEntry("user", text);
  pushRecord("user", text);
  steps = 0;
  startModel();
}

function onModelDone(code: number, errors: string, timedOut: boolean): void {
  if (lineBuffer.length > 0) handleLine(lineBuffer.trim());
  lineBuffer = "";
  if (failure.length == 0 && (code != 0 || sawDone == false)) {
    failure = errors.trim();
    if (otherText.length > 0) failure = failure + " " + otherText;
    if (timedOut) failure = "el modelo no respondió a tiempo";
    if (failure.length == 0) failure = "la respuesta se cortó";
  }
  if (failure.length > 0) {
    addEntry("error", failure);
    if (answer.length > 0 && compacting == false) keepAnswer();
    queue.set(noTexts);
    setIdle();
    return;
  }
  if (compacting) {
    newSession(systemPrompt);
    clearScreen();
    pushRecord("user", "Resumen de la conversación anterior:\n" + answer);
    addEntry("info", "conversación compactada");
    addEntry("assistant", answer);
    tokensIn.set(0);
    compacting = false;
    nextQueued();
    return;
  }
  if (answer.length > 0 || callIds.length > 0) keepAnswer();
  for (let i = 0; i < callIds.length; i++) {
    if (callIds[i].length == 0) callIds[i] = `call_${Date.now()}_${i}`;
    pushRecord("call", `${callIds[i]}\n${callNames[i]}\n${callArgs[i]}`);
  }
  if (callIds.length == 0) { nextQueued(); return; }
  nextCall();
}

function finishCall(result: string): void {
  let text: string = result.replaceAll(String.fromCharCode(0), "");
  if (text.length > maxToolText) text = "[recortado; se muestra el final]\n" + text.substring(text.length - maxToolText);
  pushRecord("tool", callIds[callPos] + "\n" + text);
  addEntry("result", text);
  callPos = callPos + 1;
}

function onToolOutput(chunk: string): void {
  toolOutput = toolOutput + chunk;
  if (toolOutput.length > 2 * maxToolText) toolOutput = toolOutput.substring(toolOutput.length - maxToolText);
}

function onToolDone(code: number, errors: string, timedOut: boolean): void {
  let result: string = toolOutput + errors;
  if (timedOut) result = result + "\n[cortado: superó el tiempo máximo]";
  else if (code != 0) result = result + `\n[código de salida ${code}]`;
  if (result.length == 0) result = "(sin salida)";
  finishCall(result);
  nextCall();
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
    runProcess("/bin/sh", ["-c", "exec 2>&1\n" + rest.substring(eol + 1)], "", parseInt(rest.substring(0, eol)), onToolOutput, onToolDone);
    return false;
  }
  finishCall("error: respuesta del plugin no reconocida");
  return true;
}

function describeCall(): void {
  addEntry("tool", `${callNames[callPos]} ${callArgs[callPos]}`);
  pendingCall.set({ tool: callNames[callPos], args: callArgs[callPos] });
}

function mustAsk(): boolean {
  return needsConfirmation(callNames[callPos]) && allowed.includes(callNames[callPos]) == false;
}

function nextCall(): void {
  while (callPos < callIds.length) {
    describeCall();
    if (mustAsk()) { phase.set("confirm"); return; }
    if (execute() == false) return;
  }
  // Lo escrito mientras tanto entra antes de la siguiente respuesta.
  while (queue.peek().length > 0) {
    const text: string = takeQueued();
    addEntry("user", text);
    pushRecord("user", text);
    steps = 0;
  }
  startModel();
}

export function submit(text: string): void {
  if (phase.peek() != "idle") { queue.set([...queue.peek(), text]); return; }
  addEntry("user", text);
  pushRecord("user", text);
  steps = 0;
  startModel();
}

// Respuesta a "¿ejecutar?": "y" sí, "a" siempre en esta sesión, "n" no.
export function answerConfirmation(choice: string): void {
  if (phase.peek() != "confirm") return;
  if (choice == "n") {
    finishCall("el usuario no ha permitido ejecutarlo");
    nextCall();
    return;
  }
  if (choice == "a") allowed.push(callNames[callPos]);
  if (execute()) nextCall();
}

// Cancela lo que esté en marcha y devuelve lo que quedaba en cola.
export function abort(): string {
  if (phase.peek() == "idle") return "";
  cancelProcess();
  if (phase.peek() == "model") {
    if (answer.length > 0 && compacting == false) keepAnswer();
  } else {
    while (callPos < callIds.length) {
      pushRecord("tool", callIds[callPos] + "\ncancelado por el usuario");
      callPos = callPos + 1;
    }
  }
  const pending: string = queue.peek().join(" ");
  queue.set(noTexts);
  addEntry("info", "cancelado");
  setIdle();
  return pending;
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
  tokensIn.set(0);
  tokensOut.set(0);
  newSession(systemPrompt);
  clearScreen();
}
