// Las partes de la pantalla son de los plugins: servicios "view:<parte>". Sin plugin, esa parte no
// existe: ni se ve ni funciona. Aquí está lo que se les cuenta y lo que pueden pedir.
//
//   view:message   un mensaje       view:input    la entrada      view:ask      el permiso
//   view:choice    una lista        view:status   el estado       view:footer   el pie
//   view:agents    los agentes      view:header   la cabecera     view:start    lo primero
//
// La carga y la respuesta son registros. Su plugin_view devuelve lo que se ve (componentes/pieza.ts) y a su
// plugin_call le llega lo que se hace con ella: "key" (una de las teclas que pidió), "raw" (cualquiera,
// solo view:input), "press" (el número de lo que se ha pulsado) o "send". Responde lo que hay que hacer:
//
//   draft / above   lo escrito y las líneas de encima      submit   un mensaje, o una orden
//   quiet           texto para el que no se ofrece nada    clipboard / detach   adjuntos
//   dictate         el botón del micrófono (hay dictado si llega dictation)
//   answer          "<pregunta>\n<y|n|a|p>"                cancel   "<pregunta>"
//   move            mueve la marca de la lista             choose   "<cuál>\n<su nombre>"
//
// y los de actions.ts.
import { canDictate, pressDictate } from "./listen";
import { later } from "./later";
import { signal } from "easy-ui/ui";
import { parseInt } from "estatic:number";
import { parseTranscript, record } from "../common";
import { answerConfirmation, askReason, cancelConfirmation, offer, pendingCall, phase, question, submitSoon } from "./agent";
import { performSoon } from "./actions";
import { askInput, attached, dropLastAttachment, takeAttachments, Attachment } from "./attachments";
import { cancelChoice, choiceTitle, choosing, moveChoice, options, Option, position, takeChoice } from "./choice";
import { runCommand } from "./commands";
import { pastedCallback } from "./callback";
import { hideFor } from "./completion";
import { addEntry } from "./state";
import { callService, hasService, modelName, pluginViewOf } from "./registry";
import { above, activity, draft, expanded, projectPath, scroll } from "./ui";

/** Cambia cada vez que una parte atiende algo: puede haber cambiado por dentro (el cursor, por ejemplo). */
export const touched = signal<number>(0);

function act(kind: string, value: string): void {
  const eol: number = value.indexOf("\n");
  const first: string = eol < 0 ? value : value.substring(0, eol);
  if (kind == "submit") send(value);
  else if (kind == "clipboard") askInput("input:clipboard", "");
  else if (kind == "dictate") pressDictate();
  else if (kind == "detach") dropLastAttachment();
  else if (kind == "answer") answerConfirmation(value.substring(eol + 1), parseInt(first));
  else if (kind == "cancel") cancelConfirmation(parseInt(first));
  else if (kind == "choose") choose(parseInt(first), value.substring(eol + 1));
  else performSoon(record(kind, value));
}

/** Lo que se envía desde la entrada: un mensaje, o una orden si empieza por "/". */
export function send(text: string): void {
  scroll.set(0);
  // La dirección en la que acabó el navegador de otro equipo: lleva un código, y no es para el modelo.
  if (pastedCallback(text)) return;
  if (text.startsWith("/")) runCommand(text.trim());
  else submitSoon(text, takeAttachments(text));
}

// Puede haber cambiado la lista mientras se pulsaba.
function choose(at: number, label: string): void {
  const all: Option[] = options.peek();
  if (at < 0 || at >= all.length || all[at].label != label) return;
  position.set(at);
  runCommand(takeChoice());
}

/** Le cuenta algo a una parte y hace lo que pida. */
export function tell(service: string, payload: string): void {
  const reply = callService(service, payload);
  if (reply.isOk() == false) { addEntry("error", reply.error()); return; }
  const parsed = parseTranscript(reply.value());
  if (parsed.isOk() == false) { addEntry("error", service + " no devuelve registros"); return; }
  const kinds: string[] = parsed.value().roles;
  const values: string[] = parsed.value().contents;
  // Lo escrito, antes que lo demás: al enviar ya tiene que estar vacío.
  if (kinds.includes("draft")) above.set(values.filter((value: string, i: number): boolean => kinds[i] == "above"));
  for (let i = 0; i < kinds.length; i++) {
    const kind: string = kinds[i];
    const value: string = values[i];
    if (kind == "draft") draft.set(value);
    else if (kind == "quiet") hideFor(value);
    else if (kind == "move") moveChoice(parseInt(value));
    // En la vuelta siguiente (por qué, en commands.ts). Una respuesta dice a qué pregunta contesta: no puede valer para otra.
    else if (kind != "above") later(() => { act(kind, value); });
  }
  touched.set(touched.peek() + 1);
}

// --- Lo que se les cuenta ---

export function fact(name: string, value: string): string { return record(name, value); }
export function count(name: string, value: number): string { return record(name, numberToString(value)); }
export function flag(name: string, on: boolean): string { return on ? record(name, "1") : ""; }

/** Cómo enseña su plugin una llamada o lo que responde una orden: registros de views.ts, o "". */
export function callView(service: string, payload: string): string { return pluginViewOf(service, "terminal", payload); }

/** Qué se está haciendo: de ahí salen el icono y el estado. */
export function doing(): string { return fact("phase", phase.get()) + fact("tool", pendingCall.get().tool) + fact("activity", activity.get()); }

export function inputData(): string {
  return doing() + flag("dictation", canDictate()) + fact("draft", draft.get()) + fact("model", modelName.get()) + fact("folder", projectPath())
    + above.get().map((line: string): string => fact("above", line)).join("")
    + attached.get().map((file: Attachment): string => fact("attached", file.name)).join("");
}

export function askData(): string {
  const call = pendingCall.get();
  return doing() + count("id", question.get()) + fact("args", call.args) + fact("view", callView("tool:" + call.tool, call.args))
    + fact("reason", askReason.get()) + fact("rules", offer.get()) + flag("expanded", expanded.get());
}

export function choiceData(): string {
  return fact("title", choiceTitle.get()) + count("position", position.get())
    + options.get().map((o: Option): string => fact("option", o.label + "\n" + o.detail)).join("");
}

// --- Cuando falta quien pregunte ---

/** Sin quien enseñe la pregunta nadie puede contestarla: se deniega, y una lista se cierra. Lo llama main.ts cada poco. */
export function closeOrphans(): void {
  if (phase.peek() == "confirm" && hasService("view:ask") == false) {
    addEntry("error", "no se permite: falta un plugin que pregunte (view:ask)");
    answerConfirmation("n", question.peek());
  }
  if (choosing() && phase.peek() != "confirm" && hasService("view:choice") == false) {
    addEntry("error", "falta un plugin que enseñe las listas (view:choice)");
    const order: string = cancelChoice();
    if (order.length > 0) runCommand(order);
  }
}
