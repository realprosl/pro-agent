// Componente Icono: un símbolo según lo que se está haciendo. Son caracteres de
// una columna (no emojis), para que no descuadren el recuadro.
import { View, theme, Text } from "easy-ui/ui";
import { Payload } from "../piece";

// Estado a partir de la fase del agente, la herramienta pendiente y lo escrito.
export function iconState(data: constRef<Payload>): string {
  const now: string = data.text("phase");
  if (data.text("activity").length > 0 && now != "confirm") return "audio";
  if (data.text("draft").startsWith("/") || now == "command") return "comando";
  if (now == "confirm" || now == "tool") return data.text("tool") == "bash" ? "terminal" : "fichero";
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
