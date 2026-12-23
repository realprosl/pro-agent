// La línea de estado (qué está haciendo) y el pie.
import { View, component, theme, Button, Row, Spread, Spinner, Text, Empty, ProgressBar } from "easy-ui/ui";
import { phase, pendingCall, queue, retryNote, summarizing } from "../agent";
import { scroll, activity } from "../ui";
import { step, elapsed } from "../task";
import { Step, clock } from "../task_format";
import { useMainWidth } from "../subagents";
import { truncate, visibleWidth } from "easy-ui/lib/ansi";
import { PluginButton, buttons } from "../buttons";
import { ask } from "../actions";
import { choosing } from "../choice";
import { Tokens, Suscripcion } from "./uso";

function Actividad(): View {
  const now: string = phase.get();
  if (now != "model" && now != "tool" && now != "command" && now != "wait") return Empty();
  const waiting: number = queue.get().length;
  const doing: string = now == "wait" ? retryNote.get() : now == "model" ? (summarizing.get() ? "resumiendo" : "pensando") : `ejecutando ${pendingCall.get().tool}`;
  const queued: string = waiting > 0 ? ` · ${waiting} en cola` : "";
  if (now == "command" && step.get().text.length > 0) return Avance(pendingCall.get().tool, step.get(), queued);
  return Row({}, Spinner({}), Text(`${doing} · esc cancela${queued}`, { color: theme().primary }));
}

// ⠋ /voice · compilando ████▌     45% · 1:23 · esc cancela
function Avance(name: string, now: Step, queued: string): View {
  const width: number = useMainWidth();
  const known: boolean = now.percent >= 0;
  const bar: boolean = known && width >= 80;      // en una terminal estrecha, solo el número
  const end: string = `${known && bar == false ? ` ${now.percent}%` : ""} · ${clock(elapsed.get())} · esc cancela${queued}`;
  // Si algo no cabe, que sea el texto: cómo cancelar se ve siempre.
  const room: number = Math.max(10, width - visibleWidth(end) - (bar ? 18 : 3));
  const color = theme().primary;
  return Row({ gap: 0 },
    Spinner({}),
    Text(" " + truncate(`${name} · ${now.text}`, room), { color: color }),
    bar ? Text(" ") : Empty(),
    bar ? ProgressBar({ value: now.percent / 100, width: 15 }) : Empty(),
    Text(end, { color: color }));
}

// Lo que hace un plugin por su cuenta, como escuchar.
function Segundo(): View {
  const text: string = activity.get();
  return text.length == 0 ? Empty() : Text(`${phase.get() == "idle" ? "" : "   "}♪ ${text}`, { color: theme().accent });
}

export function Estado(): View {
  return Row({ gap: 0 },
    Text(""),   // ocupa su línea aunque no haya nada que decir
    Actividad(),
    Segundo(),
    Text(scroll.get() > 0 ? "  ↑ desplazado (pgdn baja)" : "", { color: theme().primary }));
}

export function Pie(): View {
  return Spread({}, component("tokens", Tokens), Row({ gap: 2 }, component("suscripcion", Suscripcion), component("botones", Botones)));
}

// Los de los plugins. Se llega con el tabulador. Mientras hay que contestar a algo no están: el
// foco es de la pregunta.
function Botones(): View {
  if (phase.get() == "confirm" || choosing()) return Empty();
  return Row({ gap: 1 }, ...buttons.get().map((b: PluginButton): View => Button({ ghost: true, onPress: () => { ask(b.service, "press"); } }, Text(b.label))));
}
