// Las órdenes que encajan con lo que se escribe, encima de la entrada.
import { View, component, theme, useEffect, useFocus, useScreenSize, Key, FILL, Column, Empty, Text } from "easy-ui/ui";
import { Option } from "../choice";
import { complete, markedAt, suggestions } from "../completion";
import { draft } from "../ui";
import { clase, enWeb } from "../estilos";
import { Opciones } from "./eleccion";

const none: string[] = [];

export function Sugerencias(run: (command: string) => void): View {
  const [columns, height] = useScreenSize();
  const typed: string = draft.get();
  const all: Option[] = suggestions(typed);
  if (all.length == 0) return Empty();
  const rows: number = Math.max(3, Math.min(8, height - 12));
  const more: string = all.length > rows ? `  ${all.length} órdenes ·` : " ";
  // En el navegador el tabulador es suyo: allí se pulsa la orden.
  const tab: string = enWeb() ? "" : "tab completa · ";
  return Column({ width: FILL, style: clase("sugerencias") },
    Opciones(all, markedAt(typed), rows, (at: number, command: string): void => run(command)),
    Text(`${more} ↑↓ mueve · ${tab}enter ejecuta · esc cierra`, { color: theme().subtle }));
}

// easy-ui reserva el tabulador para pasar el foco al control siguiente. Este es ese control
// mientras hay lista: en cuanto lo recibe completa la orden, y al cerrarse la lista desaparece y
// el foco vuelve a la entrada.
export function Tabulador(): View {
  return suggestions(draft.get()).length > 0 ? component("completa", Completa) : Empty();
}

function Completa(): View {
  const reached: boolean = useFocus((k: Key): boolean => false);
  useEffect(() => { if (reached) complete(); }, [reached ? "sí" : "no"]);
  return Empty();
}
