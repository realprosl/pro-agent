// El sitio de la entrada, que es de un plugin (view:input): aquí solo se le llevan las teclas, lo
// pegado y los ficheros. Con la lista del autocompletado abierta, las flechas y enter son de ella.
import { Key, View, component, isKey, PastedFile, resetFocus, useEffect, useFocus, usePaste, useFiles, FILL, Column, Empty } from "easy-ui/ui";
import { record } from "../../common";
import { useMainWidth } from "../subagents";
import { enWeb } from "../estilos";
import { askInput } from "../attachments";
import { Shortcut, hasService, pluginKeys, pluginsVersion, shortcuts } from "../registry";
import { flag, inputData, tell } from "../pieces";
import { openWindow, rawKey } from "../panels";
import { draft, insertText } from "../ui";
import { accept, moveSuggestion, suggestions } from "../completion";
import { Pieza } from "./pieza";
import { Sugerencias, Tabulador } from "./sugerencias";

const service: string = "view:input";

function submit(text: string): void { tell(service, inputData() + record("send", text)); }

// Lo que se queda la lista.
function forList(key: string): boolean {
  if (key == "up") return moveSuggestion(-1);
  if (key == "down") return moveSuggestion(1);
  if (key != "enter" || suggestions(draft.peek()).length == 0) return false;
  // Puede que solo haya que escribir lo marcado.
  const text: string = accept(draft.peek());
  if (text.length > 0) submit(text);
  return true;
}

// Las que son del núcleo o de otro plugin, aunque se esté escribiendo.
function reserved(key: Key): boolean {
  return ["escape", "pageup", "pagedown", "shift+up", "shift+down", "tab", "ctrl+o", "ctrl+b", ...pluginKeys.peek(), ...shortcuts().map((s: Shortcut): string => s.key)].some((name: string): boolean => isKey(key, name));
}

export function Entrada(): View {
  pluginsVersion.get();
  return hasService(service) ? component("campo", Campo) : Empty();
}

// Al volver de una pregunta o de una lista, a escribir: sin esto se quedaría el foco un botón.
const once: string[] = [];

function Campo(): View {
  useEffect(() => { resetFocus(); }, once);
  const width: number = useMainWidth();
  // Lo pegado: primero el plugin de los adjuntos (¿una ruta?, ¿un texto enorme?); si tiene varias
  // líneas, aquí; y si no, va donde esté el cursor.
  usePaste((text: string): boolean => {
    // Con una ventana abierta es para ella: puede ser una clave.
    if (openWindow.peek().length > 0) return false;
    if (askInput("input:paste", text)) return true;
    if (text.trimEnd().includes("\n") == false) return false;
    insertText(text);
    return true;
  });
  // En la web: lo pegado, soltado o elegido llega ya guardado en este equipo, y se trata como
  // en el terminal un fichero soltado: una imagen se adjunta y lo demás pasa a @ruta.
  useFiles((files: PastedFile[]) => { for (const file of files) askInput("input:paste", file.path); });
  return Column({ width: FILL },
    component("sugerencias", () => Sugerencias(submit)),
    component("entrada", () => enWeb() ? Pieza(service, width, inputData(), forList) : Tecleo(width)),
    component("tabulador", Tabulador));
}

// En el terminal, todas las teclas son suyas mientras tenga el foco.
function Tecleo(width: number): View {
  const focused: boolean = useFocus((key: Key): boolean => {
    if (reserved(key)) return false;
    if (key.alt == false && forList(key.name)) return true;
    const raw: string = rawKey(key);
    if (raw.length > 0) tell(service, inputData() + record("raw", raw));
    return true;
  });
  return Pieza(service, width, inputData() + flag("focused", focused), forList);
}
