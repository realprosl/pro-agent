// La línea de estado: qué está haciendo el agente, cuánto le falta y cómo se cancela.
import { View, theme, Row, Text, Empty, ProgressBar } from "easy-ui/tui";
import { truncate, visibleWidth } from "easy-ui/lib/ansi";
import { Payload, draw } from "../piece";
import { clock } from "../tui/task_format";
import { Giro } from "../vistas/giro";

@dlexport("plugin_info") function info(): string { return "status\nview:status\nview:status: qué está haciendo"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> { return err<string>("servicio desconocido: " + service); }

function Actividad(data: Payload): View {
  const now: string = data.text("phase");
  if (now != "model" && now != "tool" && now != "command" && now != "wait") return Empty();
  const waiting: number = data.count("queue");
  const queued: string = waiting > 0 ? ` · ${waiting} en cola` : "";
  if (now == "command" && data.text("step").length > 0) return Avance(data, queued);
  const doing: string = now == "wait" ? data.text("retry") : now == "model" ? (data.flag("summarizing") ? "resumiendo" : "pensando") : `ejecutando ${data.text("tool")}`;
  return Row({}, Giro(data.count("now")), Text(`${doing} · esc cancela${queued}`, { color: theme().primary }));
}

// ⠋ /voice · compilando ████▌     45% · 1:23 · esc cancela
function Avance(data: Payload, queued: string): View {
  const width: number = data.count("width");
  const known: boolean = data.has("percent");
  const percent: number = data.count("percent");
  const bar: boolean = known && width >= 80;      // en una terminal estrecha, solo el número
  const end: string = `${known && bar == false ? ` ${percent}%` : ""} · ${clock(data.count("elapsed"))} · esc cancela${queued}`;
  // Si algo no cabe, que sea el texto: cómo cancelar se ve siempre.
  const room: number = Math.max(10, width - visibleWidth(end) - (bar ? 18 : 3));
  const color = theme().primary;
  return Row({ gap: 0 },
    Giro(data.count("now")),
    Text(" " + truncate(`${data.text("tool")} · ${data.text("step")}`, room), { color: color }),
    bar ? Text(" ") : Empty(),
    bar ? ProgressBar({ value: percent / 100, width: 15 }) : Empty(),
    Text(end, { color: color }));
}

// Lo que hace un plugin por su cuenta, como escuchar.
function Segundo(data: Payload): View {
  const text: string = data.text("activity");
  return text.length == 0 ? Empty() : Text(`${data.text("phase") == "idle" ? "" : "   "}♪ ${text}`, { color: theme().accent });
}

function Estado(data: Payload): View {
  return Row({ gap: 0 },
    Text(""),   // ocupa su línea aunque no haya nada que decir
    Actividad(data),
    Segundo(data),
    Text(data.flag("scrolled") ? "  ↑ desplazado (pgdn baja)" : "", { color: theme().primary }));
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  return ok(service != "view:status" ? "" : draw(surface, () => { const data: Payload = new Payload(payload); return Estado(data); }));
}
