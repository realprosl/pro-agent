// El componente raíz: reparte la pantalla y sus atajos generales.
import { View, component, keepAlive, useKey, useScreenSize, useUnmount, Column, Layers, Row } from "easy-ui/ui";
import { Marco } from "./componentes/dibujo";
import { Conversacion } from "./componentes/conversacion";
import { Permiso } from "./componentes/permiso";
import { Eleccion } from "./componentes/eleccion";
import { Entrada } from "./componentes/entrada";
import { Paneles, Reparto, Ventana } from "./componentes/paneles";
import { BarraLateral, SubagenteEstrecho } from "./componentes/subagentes";
import { Estado, Pie } from "./componentes/estado";
import { abort, phase, question } from "./agent";
import { runCommand } from "./commands";
import { cancelProcess } from "./proc";
import { stopWorkers } from "./workers";
import { ask } from "./actions";
import { closeSuggestions } from "./completion";
import { options, choosing, cancelChoice } from "./choice";
import { pluginKeys } from "./registry";
import { scroll, expanded } from "./ui";
import { sidebar, useMainWidth } from "./subagents";

// Los atajos que valen en las dos pantallas.
export function useAtajos(): void {
  useKey("ctrl+o", () => { expanded.set(!expanded.peek()); });
  useKey("ctrl+b", () => { sidebar.set(!sidebar.peek()); });
  // Primero, lo que tenga entre manos un plugin.
  useKey("escape", () => {
    if (choosing()) { const order: string = cancelChoice(); if (order.length > 0) runCommand(order); }
    else if (phase.peek() != "confirm" && closeSuggestions()) return;
    else if (ask("key:escape", "") == false) abort();
  });
  for (const key of pluginKeys.get()) useKey(key, () => { ask(`key:${key}`, ""); });
}

export function App(): View {
  const [columns, height] = useScreenSize();
  const width: number = useMainWidth();
  const page: number = Math.max(1, height - 8);
  useUnmount(() => { cancelProcess(); stopWorkers(); });
  useAtajos();
  useKey("pageup", () => { scroll.set(scroll.peek() + page); });
  useKey("pagedown", () => { scroll.set(Math.max(0, scroll.peek() - page)); });

  return Layers(
    Row({ gap: 1 },
      Marco({ width: width, height: height, scroll: scroll.get() },
        Column({ width: width }, component("conversacion", Conversacion)),
        Column({ width: width },
          component("reparto", Reparto),
          component("paneles", () => Paneles("bottom")),
          component("encargo", SubagenteEstrecho),
          component("estado", Estado),
          component("abajo", Abajo),
          component("pie", Pie))),
      component("subagentes", BarraLateral)),
    component("ventana", Ventana));
}

// La pregunta de permiso (cada una, un componente nuevo), una lista para elegir o el recuadro para escribir. La entrada usa keepAlive
// para conservar el historial mientras se pregunta.
export function Abajo(): View {
  if (options.get().length > 0 && phase.get() != "confirm") return component("eleccion", Eleccion);
  return phase.get() == "confirm" ? component(`permiso${question.get()}`, Permiso) : keepAlive("entrada", Entrada);
}
