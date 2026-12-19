// La línea de estado (qué está haciendo) y el pie.
import { View, component, theme, useTerminalSize, Row, Spread, Spinner, Text, Empty } from "easy-tui/tui";
import { phase, pendingCall, queue, retryNote, summarizing } from "../agent";
import { scroll } from "../ui";
import { Tokens, Suscripcion } from "./uso";

function Actividad(): View {
  const now: string = phase.get();
  if (now != "model" && now != "tool" && now != "command" && now != "wait") return Empty();
  const waiting: number = queue.get().length;
  const doing: string = now == "wait" ? retryNote.get() : now == "model" ? (summarizing.get() ? "resumiendo" : "pensando") : `ejecutando ${pendingCall.get().tool}`;
  const queued: string = waiting > 0 ? ` · ${waiting} en cola` : "";
  return Row({}, Spinner({}), Text(`${doing} · esc cancela${queued}`, { color: theme().primary }));
}

export function Estado(): View {
  return Row({ gap: 0 },
    Text(""),   // ocupa su línea aunque no haya nada que decir
    Actividad(),
    Text(scroll.get() > 0 ? "  ↑ desplazado (pgdn baja)" : "", { color: theme().primary }));
}

export function Pie(): View {
  const [width, height] = useTerminalSize();
  return Spread({ width: width }, component("tokens", Tokens), component("suscripcion", Suscripcion));
}
