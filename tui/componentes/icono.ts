// Componente Icono: un símbolo según lo que se está haciendo. Son caracteres de
// una columna (no emojis), para que no descuadren el recuadro.
import { theme } from "easy-tui/react";
import { text } from "easy-tui/lib/widgets/text";

// Estado a partir de la fase del agente, la herramienta pendiente y lo escrito.
export function iconState(phase: string, tool: string, draft: string): string {
  if (draft.startsWith("/")) return "comando";
  if (phase == "confirm" || phase == "tool") return tool == "bash" ? "terminal" : "fichero";
  if (phase == "model") return "pensando";
  return "prompt";
}

// "audio" está previsto, pero el agente aún no tiene entrada de voz.
export function Icono(state: string): string {
  const t = theme();
  if (state == "comando") return text("/", { color: t.accent, bold: true });
  if (state == "terminal") return text("$", { color: t.warning, bold: true });
  if (state == "fichero") return text("✎", { color: t.warning, bold: true });
  if (state == "pensando") return text("✦", { color: t.primary, bold: true });
  if (state == "audio") return text("♪", { color: t.accent, bold: true });
  return text("›", { color: t.primary, bold: true });
}
