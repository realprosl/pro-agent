// Las órdenes que se ofrecen mientras se escribe una: al poner "/", todas; después, las que
// empiezan por lo escrito.
import { signal } from "easy-ui/ui";
import { Option } from "./choice";
import { above, draft } from "./ui";
import { commandDetail, commandNames } from "./registry";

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

function option(label: string, detail: string): Option { return { label: label, command: label, detail: detail }; }

const nothing: Option[] = [];

// Lo escrito cuando se cerró la lista (esc, o una orden sacada del historial): no se vuelve a
// abrir hasta que cambie.
const hidden = signal<string>("");
// La marcada, y para qué texto: al seguir escribiendo se vuelve a la primera.
const marked = signal<number>(0);
const markedFor = signal<string>("");

/** Las órdenes que encajan con `typed`; ninguna si no se está escribiendo una. */
export function suggestions(typed: string): Option[] {
  if (typed.startsWith("/") == false || typed.includes(" ") || typed == hidden.get() || above.get().length > 0) return nothing;
  const all: Option[] = [...own.map((row: string[]): Option => option(row[0], row[1])), ...commandNames().map((name: string): Option => option("/" + name, commandDetail(name)))];
  const fits: Option[] = all.filter((o: Option): boolean => o.label.startsWith(typed));
  // La que ya está entera va delante de las que siguen: /model antes que /models.
  return [...fits.filter((o: Option): boolean => o.label == typed), ...fits.filter((o: Option): boolean => o.label != typed)];
}

export function markedAt(typed: string): number { return markedFor.get() == typed ? marked.get() : 0; }

/** La orden marcada para lo escrito, o "" si no hay lista. */
export function suggested(typed: string): string {
  const list: Option[] = suggestions(typed);
  return list.length > 0 ? list[Math.min(markedAt(typed), list.length - 1)].label : "";
}

/** Mueve la marca. Devuelve false si no hay lista. */
export function moveSuggestion(delta: number): boolean {
  const typed: string = draft.peek();
  const count: number = suggestions(typed).length;
  if (count == 0) return false;
  const next: number = (markedAt(typed) + delta + count) % count;
  markedFor.set(typed);
  marked.set(next);
  return true;
}

/** Escribe la marcada, lista para añadirle lo que lleve detrás. */
export function complete(): void {
  const name: string = suggested(draft.peek());
  if (name.length > 0) draft.set(name + " ");
}

/** Que no se ofrezca nada para este texto. */
export function hideFor(typed: string): void { hidden.set(typed); }

/** Cierra la lista. Devuelve false si no la había. */
export function closeSuggestions(): boolean {
  if (suggestions(draft.peek()).length == 0) return false;
  hideFor(draft.peek());
  return true;
}
