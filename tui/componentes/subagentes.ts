// La barra de la derecha: los paneles de los plugins y, debajo, un componente por cada agente
// encargado, uno debajo de otro.
import { View, Color, component, theme, useScreenSize, FILL, Box, Column, LogView, Row, Spinner, Text, Empty } from "easy-ui/ui";
import { Paneles } from "./paneles";
import { panelRows } from "../panels";
import { Subagent, subagents, sidebarWidth, minWidth } from "../subagents";
import { clean, wrapLines } from "../wrap";
import { clase, enWeb } from "../estilos";

const smallRows: number = 6;      // los ya terminados: borde, estado y tres líneas

export function BarraLateral(): View {
  const [columns, rows] = useScreenSize();
  const width: number = sidebarWidth(columns);
  if (width == 0) return Empty();
  const all: Subagent[] = subagents.get();
  const room: number = Math.max(smallRows + 1, rows - panelRows("right"));
  // Los que caben, contando con la línea que dice cuántos faltan.
  const shown: Subagent[] = all.slice(-Math.max(1, Math.floor((room - 1) / smallRows)));
  const hidden: number = all.length - shown.length;
  const last: number = shown.length - 1;
  const rest: number = room - 1 - last * smallRows;      // el último, que es el que trabaja, se queda el resto
  return Column({ width: width, style: clase("barra") },
    Paneles("right"),
    hidden > 0 ? Text(`… ${hidden} ${hidden == 1 ? "agente" : "agentes"} antes`, { color: theme().muted }) : Empty(),
    ...shown.map((agent: Subagent, i: number): View => component(`${agent.id}`, () => Subagente(agent, width, i == last ? rest : smallRows))));
}

// En una terminal estrecha, solo el que está trabajando.
export function SubagenteEstrecho(): View {
  const [columns, rows] = useScreenSize();
  if (columns >= minWidth) return Empty();
  const active: Subagent[] = subagents.get().slice(-1).filter((a: Subagent): boolean => a.state.get() == "running");
  return Column({}, ...active.map((agent: Subagent): View => component(`${agent.id}`, () => Subagente(agent, columns, smallRows))));
}

function Subagente(agent: Subagent, width: number, rows: number): View {
  const state: string = agent.state.get();
  return Box({ width: FILL, title: clean(agent.title), focused: state == "running" },
    Situacion(state, agent.tools.get()),
    Registro(agent.log.get(), width - 4, rows - 3));
}

function Situacion(state: string, tools: number): View {
  const t = theme();
  const count: string = tools == 0 ? "" : ` · ${tools} ${tools == 1 ? "herramienta" : "herramientas"}`;
  if (state == "running") return Row({}, Spinner({}), Text(`trabajando${count}`, { color: t.primary }));
  if (state == "done") return Text(`✓ terminado${count}`, { color: t.success });
  return Text(`✗ ${state == "cancelled" ? "cancelado" : "ha fallado"}${count}`, { color: t.danger });
}

interface Linea { text: string; color: Color; }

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
