// Lo que se puede poner según lo que se escribe, encima de la entrada.
import { View, component, signal, useEffect, useFocus, useScreenSize, Key, FILL, Column, Empty, Lines, Pressable } from "easy-ui/ui";
import { rawElement } from "easy-ui/lib/html/element";
import { fitWidth } from "easy-ui/lib/ansi";
import { parseInt } from "estatic:number";
import { Transcript, parseTranscript, record } from "../../common";
import { completionView } from "../registry";
import { useMainWidth } from "../subagents";
import { cleanBuffer } from "../wrap";
import { Option } from "../choice";
import { Suggestion, acceptAt, complete, markedAt, suggestions } from "../completion";
import { draft } from "../ui";
import { clase, enWeb } from "../estilos";
import { Opciones } from "./eleccion";

const once: string[] = [];

// La pinta el plugin que ofrezca complete:list. Recibe "width=…\nheight=…\nmarked=…", una línea
// en blanco y un registro item por opción ("etiqueta\ndetalle"), y su vista devuelve, en orden,
// registros item ("<cuál>\n<lo pintado>", que se puede pulsar) y line (lo demás). Para "terminal"
// son líneas con sus colores; para "html", HTML.
export function Sugerencias(send: (text: string) => void): View {
  const [columns, height] = useScreenSize();
  const width: number = useMainWidth();
  const typed: string = draft.get();
  const all: Suggestion[] = suggestions(typed);
  if (all.length == 0) return Empty();
  const room: number = Math.max(4, Math.min(9, height - 11));
  const marked: number = Math.min(markedAt(typed), all.length - 1);
  const press = (at: number): void => {
    const text: string = acceptAt(typed, at);
    if (text.length > 0) send(text);
  };
  const payload: string = `width=${width}\nheight=${room}\nmarked=${marked}\n\n` + all.map((s: Suggestion): string => record("item", s.label + "\n" + s.detail)).join("");
  const html: Transcript = enWeb() ? read(completionView("html", payload)) : new Transcript();
  if (html.roles.length > 0) return Column({ width: FILL, style: clase("sugerencias") }, ...pieces(html, press, (text: string): View => rawElement("div", "", "", once, text)));
  const lines: Transcript = read(completionView("terminal", payload));
  if (lines.roles.length > 0) return Column({ width: FILL, style: clase("sugerencias") }, ...pieces(lines, press, (text: string): View => Lines(cleanBuffer(text).split("\n").map((one: string): string => fitWidth(one, width)))).slice(0, room));
  // Sin nadie que la pinte, la lista de elegir.
  return Column({ width: FILL, style: clase("sugerencias") },
    Opciones(all.map((s: Suggestion): Option => ({ label: s.label, command: s.text, detail: s.detail })), marked, room - 1, (at: number, command: string): void => press(at)));
}

function read(reply: string): Transcript {
  const parsed = parseTranscript(reply);
  return parsed.isOk() ? parsed.value() : new Transcript();
}

function pieces(reply: Transcript, press: (at: number) => void, show: (text: string) => View): View[] {
  return reply.roles.map((role: string, i: number): View => {
    const content: string = reply.contents[i];
    if (role != "item") return show(content);
    const eol: number = content.indexOf("\n");
    const at: number = parseInt(content.substring(0, eol));
    return Pressable((): void => press(at), show(content.substring(eol + 1)));
  });
}

// easy-ui reserva el tabulador para pasar el foco al control siguiente. Este es ese control
// mientras hay lista: en cuanto lo recibe completa y se quita un momento, con lo que el foco
// vuelve a la entrada aunque la lista siga (al completar una carpeta, por ejemplo).
const away = signal<boolean>(false);

export function Tabulador(): View {
  if (away.get()) return component("vuelve", Vuelve);
  return suggestions(draft.get()).length > 0 ? component("completa", Completa) : Empty();
}

function Completa(): View {
  const reached: boolean = useFocus((k: Key): boolean => false);
  useEffect(() => { if (reached) { away.set(true); complete(); } }, [reached ? "sí" : "no"]);
  return Empty();
}

function Vuelve(): View {
  useEffect(() => { away.set(false); }, once);
  return Empty();
}
