// Los agentes encargados: en la barra de la derecha, uno debajo de otro, o encima de la entrada si la
// terminal es estrecha. El núcleo manda un registro agent por cada uno: "estado\nherramientas\ntítulo\n<lo que va contando>".
import { View, Color, theme, FILL, Box, Column, LogView, Row, Text } from "easy-ui/tui";
import { parseInt } from "estatic:number";
import { Payload, draw } from "../piece";
import { clean, wrapLines } from "../tui/wrap";
import { enWeb } from "../vistas/estilos";
import { Giro } from "../vistas/giro";

interface Agent { state: string; tools: number; title: string; log: string; }
interface Linea { text: string; color: Color; }

const smallRows: number = 6;      // los ya terminados: borde, estado y tres líneas

@dlexport("plugin_info") function info(): string { return "agents\nview:agents\nview:agents: qué hacen los agentes encargados"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> { return err<string>("servicio desconocido: " + service); }

function agentsOf(data: constRef<Payload>): Agent[] {
  return data.all("agent").map((one: string): Agent => {
    const parts: string[] = one.split("\n");
    return { state: parts[0], tools: parseInt(parts[1]), title: parts[2], log: parts.slice(3).join("\n") };
  });
}

function Agentes(all: Agent[], width: number, room: number, now: number): View {
  // Los que caben, contando con la línea que dice cuántos faltan.
  const shown: Agent[] = all.slice(-Math.max(1, Math.floor((room - 1) / smallRows)));
  const hidden: number = all.length - shown.length;
  const last: number = shown.length - 1;
  const rest: number = room - 1 - last * smallRows;      // el último, que es el que trabaja, se queda el resto
  const before: string[] = hidden > 0 ? [`… ${hidden} ${hidden == 1 ? "agente" : "agentes"} antes`] : [];
  return Column({ width: enWeb() ? FILL : width },
    ...before.map((text: string): View => Text(text, { color: theme().muted })),
    ...shown.map((agent: Agent, i: number): View => Agente(agent, width, i == last ? rest : smallRows, now)));
}

function Agente(agent: Agent, width: number, rows: number, now: number): View {
  return Box({ width: FILL, title: clean(agent.title), focused: agent.state == "running" },
    Situacion(agent.state, agent.tools, now),
    Registro(agent.log, width - 4, rows - 3));
}

function Situacion(state: string, tools: number, now: number): View {
  const t = theme();
  const count: string = tools == 0 ? "" : ` · ${tools} ${tools == 1 ? "herramienta" : "herramientas"}`;
  if (state == "running") return Row({}, Giro(now), Text(`trabajando${count}`, { color: t.primary }));
  if (state == "done") return Text(`✓ terminado${count}`, { color: t.success });
  return Text(`✗ ${state == "cancelled" ? "cancelado" : "ha fallado"}${count}`, { color: t.danger });
}

// Las últimas `max` líneas de lo que va contando.
function Registro(log: string, width: number, max: number): View {
  if (enWeb()) return LogView({ lines: log.trimEnd().split("\n").map((raw: string): string => colorOf(raw) + clean(raw)), height: 12 });
  const lines: Linea[] = [];
  for (const raw of log.trimEnd().split("\n").slice(-max)) {
    const color: Color = colorOf(raw);
    for (const part of wrapLines(raw, width)) lines.push({ text: part, color: color });
  }
  return Column({}, ...lines.slice(-max).map((line: Linea): View => Text(line.text, { color: line.color })));
}

function colorOf(line: string): Color {
  const t = theme();
  if (line.startsWith("●")) return t.accent;
  return line.startsWith("~") || line.startsWith("  ") || line.startsWith("-") ? t.muted : t.fg;
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (service != "view:agents") return ok("");
  const data: Payload = new Payload(payload);
  const all: Agent[] = agentsOf(data);
  const width: number = data.count("width");
  const room: number = data.count("height");
  const now: number = data.count("now");
  return ok(all.length == 0 ? "" : draw(surface, () => Agentes(all, width, room, now)));
}
