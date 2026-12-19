// El componente raíz: reparte la pantalla y sus atajos generales.
import { View, component, keepAlive, useKey, useTerminalSize, useUnmount, Column } from "easy-tui/tui";
import { Marco } from "./componentes/dibujo";
import { Conversacion } from "./componentes/conversacion";
import { Permiso } from "./componentes/permiso";
import { Entrada } from "./componentes/entrada";
import { Estado, Pie } from "./componentes/estado";
import { abort, phase } from "./agent";
import { cancelProcess } from "./proc";
import { draft, scroll, expanded } from "./ui";

export function App(): View {
  const [width, height] = useTerminalSize();
  const page: number = Math.max(1, height - 8);
  useUnmount(() => { cancelProcess(); });
  useKey("ctrl+o", () => { expanded.set(!expanded.peek()); });
  useKey("pageup", () => { scroll.set(scroll.peek() + page); });
  useKey("pagedown", () => { scroll.set(Math.max(0, scroll.peek() - page)); });
  useKey("escape", () => {
    const queued: string = abort();
    if (queued.length > 0) draft.set(queued);
  });

  return Marco({ width: width, height: height, scroll: scroll.get() },
    component("conversacion", Conversacion),
    Column({ width: width },
      component("estado", Estado),
      component("abajo", Abajo),
      component("pie", Pie)));
}

// La pregunta de permiso o el recuadro para escribir. La entrada usa keepAlive
// para conservar el historial mientras se pregunta.
function Abajo(): View {
  return phase.get() == "confirm" ? component("permiso", Permiso) : keepAlive("entrada", Entrada);
}
