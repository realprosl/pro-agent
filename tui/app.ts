// El componente raíz: reparte la pantalla y sus atajos generales.
import { AudioEvent, View, component, useAudio, useEffect, useKey, useScreenSize, useUnmount, Column, Layers, Row } from "easy-ui/ui";
import { Marco } from "./componentes/marco";
import { Conversacion } from "./componentes/conversacion";
import { Abajo } from "./componentes/abajo";
import { Rejilla } from "./componentes/rejilla";
import { Paneles, Reparto, Ventana } from "./componentes/paneles";
import { BarraLateral, AgenteEstrecho } from "./componentes/barra";
import { Estado, Pie } from "./componentes/estado";
import { abort, phase } from "./agent";
import { runCommand } from "./commands";
import { cancelProcess } from "./proc";
import { stopWorkers } from "./workers";
import { ask } from "./actions";
import { heard, screenFacts } from "./listen";
import { closeSuggestions } from "./completion";
import { choosing, cancelChoice } from "./choice";
import { Shortcut, pluginKeys, shortcuts } from "./registry";
import { pressShortcut } from "./shortcuts";
import { scroll, expanded, terminals } from "./ui";
import { gridAt } from "./layout";
import { sidebar, useMainWidth } from "./subagents";

// Los atajos que valen en las dos pantallas.
export function useAtajos(): void {
  useAudio((event: AudioEvent) => { heard(event); });
  useKey("ctrl+o", () => { expanded.set(!expanded.peek()); });
  useKey("ctrl+b", () => { sidebar.set(!sidebar.peek()); });
  // Primero, lo que tenga entre manos un plugin.
  useKey("escape", () => {
    if (choosing()) { const order: string = cancelChoice(); if (order.length > 0) runCommand(order); }
    else if (phase.peek() != "confirm" && closeSuggestions()) return;
    else if (ask("key:escape", "") == false) abort();
  });
  for (const key of pluginKeys.get()) useKey(key, () => { ask(`key:${key}`, screenFacts()); });
  for (const key of shortcuts().map((s: Shortcut): string => s.key)) useKey(key, () => { pressShortcut(key); });
}

// El terminal de este equipo: al salir se acaba pro-agent.
export function App(): View {
  useUnmount(() => { cancelProcess(); stopWorkers(); });
  return component("pantalla", Pantalla);
}

function Pantalla(): View {
  const [columns, height] = useScreenSize();
  const width: number = useMainWidth();
  const page: number = Math.max(1, height - 8);
  useEffect(() => { terminals.set(terminals.peek() + 1); }, []);
  useUnmount(() => { terminals.set(terminals.peek() - 1); });
  useAtajos();
  useKey("pageup", () => { scroll.set(scroll.peek() + page); });
  useKey("pagedown", () => { scroll.set(Math.max(0, scroll.peek() - page)); });
  useKey("shift+up", () => { scroll.set(scroll.peek() + 1); });
  useKey("shift+down", () => { scroll.set(Math.max(0, scroll.peek() - 1)); });

  if (gridAt(columns).length > 0) return Layers(component("rejilla", Rejilla), component("ventana", Ventana));
  return Layers(
    Row({ gap: 1 },
      Marco({ width: width, height: height, scroll: scroll.get() },
        Column({ width: width }, component("conversacion", Conversacion)),
        Column({ width: width },
          component("reparto", Reparto),
          component("paneles", () => Paneles("bottom")),
          component("encargo", AgenteEstrecho),
          component("estado", Estado),
          component("abajo", Abajo),
          component("pie", Pie))),
      component("subagentes", BarraLateral)),
    component("ventana", Ventana));
}

// Uno de otro equipo (--connect): si se va, el agente sigue con lo suyo.
export function Remota(): View { return component("pantalla", Pantalla); }
