// Componente Icono: un símbolo según lo que se está haciendo. Son caracteres de
// una columna (no emojis), para que no descuadren el recuadro.
import { theme, Row, Text } from "easy-tui/react";

// Estado a partir de la fase del agente, la herramienta pendiente y lo escrito.
export function iconState(phase: constRef<string>, tool: constRef<string>, draft: constRef<string>): string {
  if (draft.startsWith("/")) return "comando";
  if (phase == "confirm" || phase == "tool") return tool == "bash" ? "terminal" : "fichero";
  if (phase == "model") return "pensando";
  return "prompt";
}

// "audio" está previsto, pero el agente aún no tiene entrada de voz.
export function Icono(state: constRef<string>): string[] {
  const t = theme();
  if (state == "comando") return Text("/", { color: t.accent, bold: true });
  if (state == "terminal") return Text("$", { color: t.warning, bold: true });
  if (state == "fichero") return Text("✎", { color: t.warning, bold: true });
  if (state == "pensando") return Text("✦", { color: t.primary, bold: true });
  if (state == "audio") return Text("♪", { color: t.accent, bold: true });
  return Text("›", { color: t.primary, bold: true });
}

// El icono con su margen; va a la izquierda de la entrada y del permiso.
export function Margen(state: constRef<string>): string[] {
  return Row({ gap: 0 }, Text(" "), Icono(state), Text(" "));
}
