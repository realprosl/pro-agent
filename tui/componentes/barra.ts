// La barra de la derecha: los paneles de los plugins y, debajo, los agentes encargados (view:agents).
import { View, component, useAnimation, useScreenSize, Column, Empty } from "easy-ui/ui";
import { Paneles } from "./paneles";
import { panelRows } from "../panels";
import { Subagent, subagents, sidebarWidth, minWidth } from "../subagents";
import { count, fact } from "../pieces";
import { clase, enWeb } from "../estilos";
import { Pieza, nothing } from "./pieza";

const narrowRows: number = 7;

export function BarraLateral(): View {
  const [columns, rows] = useScreenSize();
  const width: number = sidebarWidth(columns);
  if (width == 0) return Empty();
  return Column({ width: width, style: clase("barra") },
    Paneles("right"),
    component("agentes", () => Agentes(subagents.get(), width, Math.max(narrowRows, rows - panelRows("right")))));
}

// En una terminal estrecha, solo el que está trabajando.
export function AgenteEstrecho(): View {
  const [columns, rows] = useScreenSize();
  if (columns >= minWidth) return Empty();
  return Agentes(subagents.get().slice(-1).filter((a: Subagent): boolean => a.state.get() == "running"), columns, narrowRows);
}

export function Agentes(all: Subagent[], width: number, room: number): View {
  if (all.length == 0) return Empty();
  const now: number = enWeb() == false && all.some((a: Subagent): boolean => a.state.get() == "running") ? useAnimation() : 0;
  return Pieza("view:agents", width, count("height", room) + count("now", now)
    + all.map((a: Subagent): string => fact("agent", `${a.state.get()}\n${a.tools.get()}\n${a.title.replaceAll("\n", " ")}\n${a.log.get()}`)).join(""), nothing);
}
