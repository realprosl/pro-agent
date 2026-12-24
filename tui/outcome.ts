// En qué ha quedado una petición: la última respuesta y, si no acabó bien, por qué.
import { Entry, entries } from "./state";

export interface Outcome { answer: string; failure: string; cancelled: boolean; }

/** Mira lo que hay en la conversación detrás de la entrada `after`. */
export function outcomeOf(after: number): Outcome {
  let answer: string = "";
  let failure: string = "";
  let cancelled: boolean = false;
  for (const entry of entries.peek()) {
    if (entry.id <= after) continue;
    const text: string = entry.text.peek();
    if (entry.kind == "assistant") { answer = text; failure = ""; }
    else if (entry.kind == "error") failure = text;
    else if (entry.kind == "info" && (text.startsWith("límite de ") || text.startsWith("respuesta cortada"))) failure = text;
    else if (entry.kind == "info" && text == "cancelado") cancelled = true;
    else if (entry.kind == "tool") answer = "";
    else if (entry.kind == "user") cancelled = false;
  }
  if (failure.length == 0 && answer.trim().length == 0) failure = "el modelo no respondió nada";
  return { answer: answer, failure: failure, cancelled: cancelled };
}
