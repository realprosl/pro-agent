// Lo que se ofrece mientras se escribe. Lo deciden los plugins (servicios "complete:<nombre>");
// aquí se guarda la lista y cuál está marcada. Reciben registros:
//
//   text       la línea que se está escribiendo
//   command    si empieza por "/", cada orden que hay: "/nombre\n<qué hace>"
//   model      si empieza por "/model", los de otros plugins: "nombre\n<detalle>"
//   current    y el modelo guardado en uso
//
// y responden con lo que se puede poner, "etiqueta\n<la línea entera>\n<detalle>":
//
//   option     enter la escribe      run   enter la ejecuta
//
// Cómo se ve también es de un plugin: la vista de "complete:list" (componentes/sugerencias.ts).
import { signal } from "easy-ui/ui";
import { parseTranscript, record } from "../common";
import { above, draft } from "./ui";
import { commandDetail, commandNames, completions, hasCompletionView, pluginModels, pluginsVersion, savedModel } from "./registry";

export interface Suggestion { label: string; text: string; detail: string; run: boolean; }

const own: string[][] = [
  ["/help", "órdenes y teclas"],
  ["/new", "empieza otra conversación"],
  ["/compact", "resume lo hablado para dejar sitio"],
  ["/model", "elige el modelo"],
  ["/tools", "las herramientas que tiene el agente"],
  ["/plugin", "instala, actualiza y quita plugins"],
  ["/web", "ábrelo en el navegador"],
  ["/clear", "limpia la pantalla"],
  ["/quit", "sale"],
];

const nothing: Suggestion[] = [];

// Lo escrito cuando se cerró la lista (esc, o algo sacado del historial): no se vuelve a abrir
// hasta que cambie.
const hidden = signal<string>("");
// La marcada, y en qué pregunta: al seguir escribiendo se vuelve a la primera.
const marked = signal<number>(0);
const markedIn = signal<number>(0);

// Se pregunta una vez por texto: la pantalla lo pide varias veces cada vez que se pinta.
let askedText: string = "";
let askedVersion: number = -1;
let question: number = 0;
let answer: Suggestion[] = [];

function ask(typed: string): Suggestion[] {
  if (typed == askedText && askedVersion == pluginsVersion()) return answer;
  askedText = typed;
  askedVersion = pluginsVersion();
  question = question + 1;
  let payload: string = record("text", typed);
  if (typed.startsWith("/")) {
    payload = payload + own.map((row: string[]): string => record("command", row[0] + "\n" + row[1])).join("")
      + commandNames().map((name: string): string => record("command", "/" + name + "\n" + commandDetail(name))).join("");
  }
  if (typed.startsWith("/model")) payload = payload + pluginModels().map((row: string): string => record("model", row.replace("\t", "\n"))).join("") + record("current", savedModel());
  const found: Suggestion[] = [];
  for (const reply of completions(payload)) {
    const parsed = parseTranscript(reply);
    if (parsed.isOk() == false) continue;
    for (let i = 0; i < parsed.value().roles.length; i++) {
      const parts: string[] = parsed.value().contents[i].split("\n");
      if (parts.length >= 2) found.push({ label: parts[0], text: parts[1], detail: parts.slice(2).join(" "), run: parsed.value().roles[i] == "run" });
    }
  }
  answer = found;
  return found;
}

/** Lo que se ofrece para `typed`. */
export function suggestions(typed: string): Suggestion[] {
  if (typed.length == 0 || typed == hidden.get() || hasCompletionView() == false) return nothing;
  // Con líneas ya escritas encima, lo que empieza por "/" no es una orden.
  if (typed.startsWith("/") && above.get().length > 0) return nothing;
  return ask(typed);
}

export function markedAt(typed: string): number { return typed == askedText && markedIn.get() == question ? marked.get() : 0; }

/** Mueve la marca. Devuelve false si no hay lista. */
export function moveSuggestion(delta: number): boolean {
  const typed: string = draft.peek();
  const count: number = suggestions(typed).length;
  if (count == 0) return false;
  const next: number = (markedAt(typed) + delta + count) % count;
  markedIn.set(question);
  marked.set(next);
  return true;
}

/** Enter: lo que hay que enviar, o "" si solo se ha escrito lo marcado. */
export function accept(typed: string): string {
  const list: Suggestion[] = suggestions(typed);
  return list.length == 0 ? typed : take(typed, list[Math.min(markedAt(typed), list.length - 1)]);
}

/** Lo mismo con una en concreto (al pulsarla). */
export function acceptAt(typed: string, at: number): string {
  const list: Suggestion[] = suggestions(typed);
  return at < list.length ? take(typed, list[at]) : "";
}

function take(typed: string, one: Suggestion): string {
  if (one.run || one.text.trim() == typed.trim()) return one.text.trimEnd();
  draft.set(one.text);
  return "";
}

/** Tab: escribe la marcada, sin ejecutarla. */
export function complete(): void {
  const typed: string = draft.peek();
  const list: Suggestion[] = suggestions(typed);
  if (list.length > 0) draft.set(list[Math.min(markedAt(typed), list.length - 1)].text);
}

/** Que no se ofrezca nada para este texto. */
export function hideFor(typed: string): void { hidden.set(typed); }

/** Cierra la lista. Devuelve false si no la había. */
export function closeSuggestions(): boolean {
  if (suggestions(draft.peek()).length == 0) return false;
  hideFor(draft.peek());
  return true;
}
