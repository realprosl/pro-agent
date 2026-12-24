// Sin plugin que enseñe la conversación ni donde escribir, pro-agent es una orden como otra cualquiera: cada
// línea de la entrada es un mensaje (o una orden, si empieza por "/") y las respuestas van a la salida. Lo
// demás (herramientas, avisos, preguntas) va por la de errores, para que se pueda encadenar:
//
//   echo "resume el README" | pro-agent | tee resumen.md
//
// Con alguien delante, los permisos y las listas se contestan escribiendo; si no, nadie puede autorizar.
import { exitProcess } from "estatic:process";
import process from "estatic:process";
import { parseInt } from "estatic:number";
import terminal from "estatic:terminal";
import { answerConfirmation, askReason, offer, pendingCall, phase, question, queue, setUnattended } from "./agent";
import { cancelChoice, choiceTitle, choosing, options, Option, position, takeChoice } from "./choice";
import { runCommand } from "./commands";
import { send } from "./pieces";
import { onProgress } from "./progress";
import { ProgressText, callText, plainRecords } from "./progress_format";
import { pluginViewOf } from "./registry";
import { entries, Entry } from "./state";

let live: boolean = false;         // hay alguien delante
let partial: string = "";
let pending: string[] = [];
let ended: boolean = false;
let failed: boolean = false;
let open: boolean = false;         // la respuesta va por mitad de una línea
let seen: number = 0;              // la última entrada contada
let asked: string = "";            // por lo que ya se ha preguntado
let ready: boolean = false;        // ya se ha enseñado que se puede escribir
const steps: ProgressText = new ProgressText();

function out(text: string): void { if (terminal.write(text) == false || terminal.flush() == false) exitProcess(1); }
function closeAnswer(): void { if (open) out("\n"); open = false; }
function note(text: string): void { closeAnswer(); process.stderr.write(text); ready = false; }

function told(kind: string, text: string): void {
  if (kind == "text") {
    if (text.length == 0) return;
    out(text);
    open = text.endsWith("\n") == false;
    return;
  }
  // El razonamiento y lo de los agentes encargados, no: es ruido.
  if (kind == "tool" || kind == "result" || kind == "info" || kind == "error" || kind == "retry") note(steps.add(kind, text, ""));
  if (kind == "error") failed = true;
}

// Lo que no cuenta progress: lo que responden las órdenes, que sí va a la salida.
function tellEntries(): void {
  for (const entry of entries.peek().filter((e: Entry): boolean => e.id > seen)) {
    seen = entry.id;
    const text: string = entry.text.peek();
    if (entry.kind == "view" || entry.kind == "review") { closeAnswer(); out(plainRecords(text) + "\n"); }
    if (entry.kind != "command") continue;
    const space: number = text.indexOf(" ");
    const shown: string = plainRecords(pluginViewOf(text.substring(0, space), "terminal", text.substring(space + 1)));
    closeAnswer();
    out((shown.length > 0 ? shown : text.substring(space + 1)) + "\n");
  }
}

// Pregunta una vez por cada cosa. Devuelve false si no hay nada que contestar.
function askNow(): boolean {
  if (phase.peek() == "confirm") {
    const call = pendingCall.peek();
    if (asked != `permiso${question.peek()}`) {
      asked = `permiso${question.peek()}`;
      const always: string = offer.peek().length > 0 ? `, a: siempre en esta sesión, p: siempre en este proyecto (${offer.peek().split("\n").join(" y ")})` : "";
      note(callText(`${call.tool} ${call.args}`) + "\n" + (askReason.peek().length > 0 ? "ojo: " + askReason.peek() + "\n" : "") + `¿Permitir ${call.tool}? (y: sí, n: no${always}) `);
    }
    return true;
  }
  if (choosing() == false) return false;
  if (asked != choiceTitle.peek()) {
    asked = choiceTitle.peek();
    note(choiceTitle.peek() + "\n" + options.peek().map((o: Option, i: number): string => `  ${i + 1}  ${o.label}  ${o.detail}\n`).join("") + "número (nada: cancelar) ");
  }
  return true;
}

function reply(line: string): void {
  const text: string = line.trim().toLowerCase();
  asked = "";
  if (phase.peek() == "confirm") {
    const choice: string = text == "s" || text == "sí" || text == "si" ? "y" : text;
    if (["y", "n", "a", "p"].includes(choice)) answerConfirmation(choice, question.peek());
    return;
  }
  const at: number = text.length == 0 ? 0 : parseInt(text);
  if (at >= 1 && at <= options.peek().length) { position.set(at - 1); runCommand(takeChoice()); return; }
  const order: string = cancelChoice();
  if (order.length > 0) runCommand(order);
}

/** Llamar cada poco. */
export function tickLines(): void {
  tellEntries();
  const asking: boolean = askNow();
  const idle: boolean = phase.peek() == "idle" && queue.peek().length == 0;
  if (asking == false && idle == false) return;
  closeAnswer();
  if (pending.length > 0) {
    const line: string = pending[0];
    pending = pending.slice(1);
    ready = false;
    if (asking) reply(line);
    else if (line.trim().length > 0) { failed = false; send(line); }
    return;
  }
  if (ended) exitProcess(failed ? 1 : 0);
  if (live && asking == false && ready == false) { process.stderr.write("› "); ready = true; }
}

export function startLines(): void {
  live = terminal.isTTY();
  if (live == false) setUnattended();
  onProgress(told);
  // Lo de antes (la sesión recuperada, el arranque) ya se vio, menos lo que haya fallado.
  for (const entry of entries.peek()) { seen = entry.id; if (entry.kind == "error") told("error", entry.text.peek()); }
  failed = false;
  process.stdin.on("data", (chunk: string) => {
    const lines: string[] = (partial + chunk).split("\n");
    partial = lines[lines.length - 1];
    pending = [...pending, ...lines.slice(0, -1)];
  });
  process.stdin.on("end", () => { if (partial.length > 0) pending = [...pending, partial]; partial = ""; ended = true; });
}
