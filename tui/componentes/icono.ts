// Componente Icono: un símbolo según lo que se está haciendo. Son caracteres de
// una columna (no emojis), para que no descuadren el recuadro.
import { View, component, theme, Row, Text } from "easy-tui/tui";
import { phase, pendingCall } from "../agent";
import { draft, activity } from "../ui";

// Estado a partir de la fase del agente, la herramienta pendiente y lo escrito.
function iconState(): string {
  if (activity.get().length > 0 && phase.get() != "confirm") return "audio";
  if (draft.get().startsWith("/")) return "comando";
  const now: string = phase.get();
  if (now == "command") return "comando";
  if (now == "confirm" || now == "tool") return pendingCall.get().tool == "bash" ? "terminal" : "fichero";
  return now == "model" || now == "wait" ? "pensando" : "prompt";
}

export function Icono(state: string): View {
  const t = theme();
  if (state == "comando") return Text("»", { color: t.accent, bold: true });
  if (state == "terminal") return Text("$", { color: t.warning, bold: true });
  if (state == "fichero") return Text("✎", { color: t.warning, bold: true });
  if (state == "pensando") return Text("✦", { color: t.primary, bold: true });
  if (state == "audio") return Text("♪", { color: t.accent, bold: true });
  return Text("›", { color: t.primary, bold: true });
}

// El estado de ahora, con su espacio detrás: va dentro del recuadro de la entrada y
// del de la pregunta. Se actualiza solo.
export function IconoEstado(): View {
  return component("icono", () => Row({ gap: 0 }, Icono(iconState()), Text(" ")));
}
