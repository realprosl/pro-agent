// Los paneles de los plugins: el borde y el sitio los pone el core; lo de dentro, el plugin.
import { Key, View, component, useEffect, useFocus, useTerminalSize, Box, Column, Lines, Modal, Empty } from "easy-tui/tui";
import { phase } from "../agent";
import { perform } from "../actions";
import { Panel, panels, layoutPanels, windowPanels, closeWindow, typeInWindow } from "../panels";
import { barWidth, subagents, useMainWidth } from "../subagents";

export function Paneles(place: string, width: number): View {
  return Column({},
    ...panels.get().filter((p: Panel): boolean => p.place == place)
      .map((p: Panel): View => component(`panel${p.id}`, () => Caja(p, width))));
}

function Caja(panel: Panel, width: number): View {
  if (panel.rows.get() == 0) return Empty();
  return Box({ width: width, title: panel.title.get() }, Lines(panel.lines.get()));
}

// La ventana que haya abierta un plugin, encima de todo. Si hay que contestar a un permiso, se
// aparta hasta entonces.
export function Ventana(): View {
  const open: Panel[] = phase.get() == "confirm" ? [] : windowPanels();
  if (open.length == 0) return Empty();
  return Modal({ title: open[0].title.get(), footer: "esc cierra", onClose: () => { closeWindow(""); } },
    component(`ventana${open[0].id}`, () => Contenido(open[0])));
}

function Contenido(panel: Panel): View {
  useFocus((key: Key): boolean => {
    if (key.name == "escape") return false;
    const asked: string = typeInWindow(key);
    if (asked.length > 0) perform(asked);
    return true;
  });
  return Lines(panel.lines.get());
}

// Reparte el sitio cuando cambia algo de lo que depende. No pinta nada.
export function Reparto(): View {
  const [columns, rows] = useTerminalSize();
  const main: number = useMainWidth();
  const bar: number = barWidth(columns);
  const all: Panel[] = panels.get();
  const beside: number = Math.max(1, all.filter((p: Panel): boolean => p.place == "right").length);
  // Con subagentes, la mitad de la barra es para ellos.
  const half: number = subagents.get().length > 0 ? Math.floor(rows / 2) : rows;
  const right: number = Math.floor(half / beside) - 2;
  const bottom: number = rows < 20 ? 0 : Math.min(10, Math.floor(rows / 4));
  useEffect(() => { layoutPanels(bar - 4, right, main - 4, bottom, Math.min(80, columns - 10), Math.min(30, rows - 8)); },
    [`${columns}x${rows}`, `${bar}`, `${right}`, `${main}`, `${bottom}`, ...all.map((p: Panel): string => `${p.id}`)]);
  return Empty();
}
