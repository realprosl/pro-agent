// La conversación. Cada mensaje es un componente: al llegar un trozo de
// respuesta solo se rehace el último.
import { View, component, useTerminalSize, Column } from "easy-tui/tui";
import { useMainWidth } from "../subagents";
import { entries, Entry } from "../state";
import { scroll } from "../ui";
import { Mensaje } from "./mensaje";

export function Conversacion(): View {
  const [columns, height] = useTerminalSize();
  const width: number = useMainWidth();
  // Un mensaje ocupa al menos una línea: con estos basta para llenar lo que se ve.
  const visible: Entry[] = entries.get().slice(-(height + scroll.get()));
  return Column({ width: width },
    ...visible.map((entry: Entry): View => component(`${entry.id}`, () => Mensaje(entry, width))));
}
