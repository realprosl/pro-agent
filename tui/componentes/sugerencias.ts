// Lo que se puede poner según lo que se escribe, encima de la entrada.
import { View, component, theme, signal, useEffect, useFocus, useScreenSize, Key, FILL, Column, Empty, Text } from "easy-ui/ui";
import { Option } from "../choice";
import { Suggestion, acceptAt, complete, markedAt, suggestions } from "../completion";
import { draft } from "../ui";
import { clase, enWeb } from "../estilos";
import { Opciones } from "./eleccion";

export function Sugerencias(send: (text: string) => void): View {
  const [columns, height] = useScreenSize();
  const typed: string = draft.get();
  const all: Option[] = suggestions(typed).map((s: Suggestion): Option => ({ label: s.label, command: s.text, detail: s.detail }));
  if (all.length == 0) return Empty();
  const rows: number = Math.max(3, Math.min(8, height - 12));
  const more: string = all.length > rows ? `  ${all.length} en total ·` : " ";
  // En el navegador el tabulador es suyo: allí se pulsa.
  const tab: string = enWeb() ? "" : "tab completa · ";
  return Column({ width: FILL, style: clase("sugerencias") },
    Opciones(all, markedAt(typed), rows, (at: number, command: string): void => {
      const text: string = acceptAt(typed, at);
      if (text.length > 0) send(text);
    }),
    Text(`${more} ↑↓ mueve · ${tab}enter elige · esc cierra`, { color: theme().subtle }));
}

// easy-ui reserva el tabulador para pasar el foco al control siguiente. Este es ese control
// mientras hay lista: en cuanto lo recibe completa y se quita un momento, con lo que el foco
// vuelve a la entrada aunque la lista siga (al completar una carpeta, por ejemplo).
const away = signal<boolean>(false);
const once: string[] = [];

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
