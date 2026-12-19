// La línea de estado (qué está haciendo) y el pie.
import { View, theme, useTerminalSize, Column, Row, Spinner, Text, Empty } from "easy-tui/tui";
import { phase, pendingCall, queue, retryNote, tokensIn, tokensOut } from "../agent";
import { modelName } from "../registry";
import { scroll } from "../ui";

let project: string = "";

export function setProject(path: string): void { project = path; }

function Actividad(): View {
  const now: string = phase.get();
  if (now != "model" && now != "tool" && now != "command" && now != "wait") return Empty();
  const waiting: number = queue.get().length;
  const doing: string = now == "wait" ? retryNote.get() : now == "model" ? "pensando" : `ejecutando ${pendingCall.get().tool}`;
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
  return Column({ width: width },
    Text(`${project} · ${modelName.get()} · ↑${tokensIn.get()} ↓${tokensOut.get()} tokens`, { color: theme().subtle }));
}
