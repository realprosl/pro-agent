// Los paneles de los plugins: el borde y el sitio los pone el core; lo de dentro, el plugin.
import { Key, View, component, useEffect, useFocus, usePaste, useScreenSize, FILL, Box, Column, Lines, Modal, Empty, Button, Text } from "easy-ui/ui";
import { makeKey } from "easy-ui/lib/keys";
import { phase } from "../agent";
import { performSoon } from "../actions";
import { clase, enWeb } from "../estilos";
import { Transcript } from "../../common";
import { Html, Piezas, readPieces } from "./pieza";
import { hasTerminal, terminals } from "../ui";
import { Panel, panels, layoutPanels, windowPanels, closeWindow, typeInWindow, pressInWindow, windowHtml } from "../panels";
import { barWidth, subagents, useMainWidth } from "../subagents";

export function Paneles(place: string): View {
  return Column({ width: FILL },
    ...panels.get().filter((p: Panel): boolean => p.place == place)
      .map((p: Panel): View => component(`panel${p.id}`, () => Caja(p))));
}

export function Caja(panel: Panel): View {
  if (panel.rows.get() == 0) return Empty();
  return Box({ width: FILL, title: panel.title.get() }, Lines(panel.lines.get()));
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
  const forward = (key: Key): boolean => {
    if (key.name == "escape") return false;
    const asked: string = typeInWindow(key);
    if (asked.length > 0) performSoon(asked);
    return true;
  };
  useFocus(forward);
  // En el navegador lo pegado no llega como una tecla.
  usePaste((text: string): boolean => forward(makeKey("paste", text)));
  const lines: string[] = panel.lines.get();
  const html: Transcript = enWeb() ? readPieces(windowHtml(panel)) : new Transcript();
  if (html.roles.length == 0) return Lines(lines);
  const press = (at: number): void => {
    const asked: string = pressInWindow(at);
    if (asked.length > 0) performSoon(asked);
  };
  // En un móvil no hay tecla esc.
  return Column({ width: FILL, style: clase("ventana") },
    Column({ width: FILL, style: clase("piezas") }, ...Piezas(html, press, Html)),
    Button({ ghost: true, onPress: () => { closeWindow(""); } }, Text("cerrar")));
}

// Reparte el sitio cuando cambia algo de lo que depende. No pinta nada. Un panel tiene un solo
// tamaño: si está el terminal, manda el suyo.
export function Reparto(): View {
  const mine: boolean = enWeb() == false || hasTerminal() == false;
  const [columns, rows] = useScreenSize();
  const main: number = useMainWidth();
  const bar: number = barWidth(columns);
  const all: Panel[] = panels.get();
  const beside: number = Math.max(1, all.filter((p: Panel): boolean => p.place == "right").length);
  // Con subagentes, la mitad de la barra es para ellos.
  const half: number = subagents.get().length > 0 ? Math.floor(rows / 2) : rows;
  const right: number = Math.floor(half / beside) - 2;
  const bottom: number = rows < 20 ? 0 : Math.min(10, Math.floor(rows / 4));
  useEffect(() => { if (mine) layoutPanels(bar - 4, right, main - 4, bottom, Math.min(80, columns - 10), Math.min(30, rows - 8)); },
    [`${mine} ${terminals.get()}`, `${columns}x${rows}`, `${bar}`, `${right}`, `${main}`, `${bottom}`, ...all.map((p: Panel): string => `${p.id}`)]);
  return Empty();
}
