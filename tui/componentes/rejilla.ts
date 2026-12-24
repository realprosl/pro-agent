// La pantalla repartida con la matriz de la configuración (grid.ts). En el navegador la coloca él, con
// CSS; en el terminal se hace aquí, al pintar, que es cuando se sabe cuánto ocupa cada cosa.
import { View, component, host, painted, provide, signal, useEffect, useScreenSize, FILL, Column, Row, Spread, Empty } from "easy-ui/ui";
import { parseInt } from "estatic:number";
import { fitWidth } from "easy-ui/lib/ansi";
import { Area, Grid, Size, hole, measure, naturals, settle, spanOf, startOf, withRow } from "../grid";
import { gridAt, isFirst, partOf } from "../layout";
import { phase } from "../agent";
import { buttons } from "../buttons";
import { options } from "../choice";
import { Panel, Room, layoutGrid, panels } from "../panels";
import { hasService, pluginsVersion } from "../registry";
import { sidebar, subagents } from "../subagents";
import { hasTerminal, scroll, terminals } from "../ui";
import { celda, enWeb } from "../estilos";
import { Abajo } from "./abajo";
import { Agentes } from "./barra";
import { Conversacion } from "./conversacion";
import { Botones, Estado, Lado } from "./estado";
import { ventanaDe } from "./marco";
import { Caja } from "./paneles";

const gap: number = 1;
// El sitio de las preguntas si la entrada no está en la matriz: nunca se quedan sin enseñar.
const asker: string = "?";

// Lo que ocupó cada cosa la última vez que se pintó: "120x40 ancho nombre=n" y "120x40 alto nombre=n". Puede haber
// terminales de varios tamaños a la vez: cada uno mira lo del suyo.
const measured = signal<string>("");
let sent: string = "";
function lastSize(what: string, fallback: number): number {
  const [columns, rows] = useScreenSize();
  const name: string = `${columns}x${rows} ${what}=`;
  for (const one of measured.get().split("\n")) { if (one.startsWith(name)) return parseInt(one.substring(name.length)); }
  return fallback;
}
// Se llama al pintar, y ahí no se puede cambiar lo que se está pintando: después.
function remember(screen: string, sizes: string[]): void {
  const others: string[] = sent.split("\n").filter((one: string): boolean => one.length > 0 && one.startsWith(screen + " ") == false);
  const mine: string[] = sizes.map((one: string): string => screen + " " + one);
  // Los de tamaños que ya no hay se van olvidando.
  const all: string = [...others.slice(-100), ...mine].join("\n");
  if (mine.join("\n") == sent.split("\n").filter((one: string): boolean => one.startsWith(screen + " ")).join("\n")) return;
  sent = all;
  setTimeout(() => { measured.set(all); }, 0);
}

function placeOf(name: string): string { return name == asker ? "view:input" : partOf(name); }

function isShown(whole: Grid, name: string, asking: boolean): boolean {
  if (name == asker) return true;
  const part: string = partOf(name);
  if (part.length == 0 || isFirst(whole, name) == false) return false;
  if (part == "buttons") return buttons.get().length > 0;
  if (part == "view:agents") return sidebar.get() && subagents.get().length > 0;
  if (part.startsWith("panel:")) return (sidebar.get() || part.startsWith("panel:right:") == false) && panels.get().some((p: Panel): boolean => p.service == part && p.rows.get() > 0);
  return hasService(part);
}

// Lo que mide lo que ocupa, en vez de llenar su columna.
function isNatural(grid: Grid, a: Area): boolean { return a.cols == 1 && grid.columns[a.col].kind == "auto" && ["buttons", "view:footer", "view:status"].includes(placeOf(a.name)); }

function widthsOf(grid: Grid, columns: number): number[] {
  const needs: number[] = grid.areas.map((a: Area): number => a.name == hole ? 0 : isNatural(grid, a) ? lastSize("ancho " + a.name, 12) : 24);
  return measure(grid.columns, naturals(grid.columns, grid.areas.map((a: Area): number => a.col), grid.areas.map((a: Area): number => a.cols), needs, gap), columns - gap * (grid.columns.length - 1), 10);
}

// Las líneas que puede ocupar: las suyas, o media pantalla si su fila crece con él.
function heightOf(grid: Grid, a: Area, rows: number): number {
  const mine: Size[] = grid.rows.slice(a.row, a.row + a.rows);
  if (mine.every((s: Size): boolean => s.kind == "auto")) return Math.floor(rows / 2);
  if (mine.every((s: Size): boolean => s.kind == "fixed")) return mine.reduce((sum: number, s: Size): number => sum + s.n, 0);
  return enWeb() ? Math.max(3, rows - 8) : lastSize("alto " + a.name, Math.max(3, rows - 8));
}

export function Rejilla(): View {
  const [columns, screen] = useScreenSize();
  // En el navegador, menos la cabecera.
  const rows: number = enWeb() ? screen - 2 : screen;
  pluginsVersion.get();
  const asking: boolean = phase.get() == "confirm" || options.get().length > 0;
  const given: Grid = gridAt(columns)[0];
  const whole: Grid = asking && given.areas.some((a: Area): boolean => partOf(a.name) == "view:input") == false ? withRow(given, asker) : given;
  const grid: Grid = settle(whole, (name: string): boolean => isShown(whole, name, asking));
  const widths: number[] = widthsOf(grid, columns);
  usePanelRooms(whole, grid, columns, screen, rows, widths);
  // La entrada, la primera: es la que empieza con el foco.
  const isInput = (a: Area): boolean => placeOf(a.name) == "view:input";
  const areas: Area[] = [...grid.areas.filter((a: Area): boolean => isInput(a)), ...grid.areas.filter((a: Area): boolean => isInput(a) == false && a.name != hole)];
  const cells: View[] = areas.map((a: Area): View => {
    const width: number = spanOf(widths, a.col, a.cols, gap);
    const natural: boolean = isNatural(grid, a);
    const height: number = heightOf(grid, a, rows);
    // Los botones, pegados al borde si lo tocan, como en el pie de siempre.
    const right: boolean = a.col > 0 && a.col + a.cols == grid.columns.length;
    return component(`celda ${a.name}`, () => provide("width", `${width}`, () => Sitio(placeOf(a.name), width, height, natural, right)));
  });
  if (enWeb() == false) return Pintada({ columns: grid.columns, rows: grid.rows, areas: areas }, widths, columns, rows, scroll.get(), cells);
  return Column({ width: FILL, style: celda("rejilla", `grid-template-columns:${grid.columns.map((s: Size, i: number): string => cssColumn(s, widths[i])).join(" ")};grid-template-rows:${grid.rows.map((s: Size, i: number): string => cssRow(s, areas.some((a: Area): boolean => a.rows == 1 && a.row == i && scrolls(placeOf(a.name))))).join(" ")}`) },
    ...areas.map((a: Area, i: number): View => Column({ width: FILL, style: celda("celda", `grid-area:${a.row + 1}/${a.col + 1}/${a.row + a.rows + 1}/${a.col + a.cols + 1}`) }, cells[i])));
}

function scrolls(part: string): boolean { return part == "view:message" || part == "view:agents" || part.startsWith("panel:"); }
function cssColumn(s: Size, width: number): string { return s.kind == "fr" ? `minmax(0,${s.n}fr)` : s.kind == "auto" ? "max-content" : `${Math.min(s.n, width)}ch`; }
// Una fila fija crece si lo que lleva no se puede desplazar: un botón mide más que una línea.
function cssRow(s: Size, fixed: boolean): string { return s.kind == "fr" ? `minmax(0,${s.n}fr)` : s.kind == "auto" ? "auto" : fixed ? `calc(${s.n}*1.6rem)` : `minmax(calc(${s.n}*1.6rem),max-content)`; }

// Los paneles se pintan con un tamaño dado. Al que aún no se ve se le da el que tendría.
function usePanelRooms(whole: Grid, grid: Grid, columns: number, screen: number, rows: number, widths: number[]): void {
  const all: number[] = widthsOf(whole, columns);
  const areas: Area[] = whole.areas.filter((a: Area): boolean => placeOf(a.name).startsWith("panel:"));
  const rooms: Room[] = areas.map((a: Area): Room => {
    const now: Area[] = grid.areas.filter((b: Area): boolean => b.name == a.name);
    const width: number = now.length > 0 ? spanOf(widths, now[0].col, now[0].cols, gap) : spanOf(all, a.col, a.cols, gap);
    return { width: width - 4, height: (now.length > 0 ? heightOf(grid, now[0], rows) : heightOf(whole, a, rows)) - 2 };
  });
  const names: string[] = areas.map((a: Area): string => placeOf(a.name));
  // Un panel tiene un solo tamaño: si está el terminal, manda el suyo.
  const mine: boolean = enWeb() == false || hasTerminal() == false;
  useEffect(() => { if (mine) layoutGrid(names, rooms, { width: Math.min(80, columns - 10), height: Math.min(30, screen - 8) }); },
    [`${mine} ${terminals.get()}`, `${columns}x${screen}`, ...names, ...rooms.map((r: Room): string => `${r.width}x${r.height}`), ...panels.get().map((p: Panel): string => `${p.id}`)]);
}

function Sitio(part: string, width: number, height: number, natural: boolean, right: boolean): View {
  if (part == "view:message") return component("conversacion", Conversacion);
  if (part == "view:input") return component("abajo", Abajo);
  if (part == "view:status") return component("estado", Estado);
  if (part == "view:footer") return natural ? Row({ gap: 2 }, component("izquierda", () => Lado("left")), component("derecha", () => Lado("right"))) : Spread({}, component("izquierda", () => Lado("left")), component("derecha", () => Lado("right")));
  if (part == "buttons") return natural || right == false ? component("botones", Botones) : Spread({}, Empty(), component("botones", Botones));
  if (part == "view:agents") return component("agentes", () => Agentes(subagents.get(), width, height));
  return component("panel", () => Column({ width: FILL }, ...panels.get().filter((p: Panel): boolean => p.service == part).map((p: Panel): View => component(`panel${p.id}`, () => Caja(p)))));
}

// --- En el terminal ---

function Pintada(grid: Grid, widths: number[], columns: number, height: number, up: number, cells: View[]): View {
  const areas: Area[] = grid.areas;
  const natural: boolean[] = areas.map((a: Area): boolean => isNatural(grid, a));
  const parts: string[] = areas.map((a: Area): string => placeOf(a.name));
  const children: View[] = cells.map((cell: View, i: number): View => natural[i] ? Row({ gap: 0 }, cell) : Column({ width: spanOf(widths, areas[i].col, areas[i].cols, gap) }, cell));
  return host(children, (me: View) => {
    let self: View = me;
    const lines: string[][] = areas.map((a: Area, i: number): string[] => painted(self.children[i]).lines);
    const needs: number[] = lines.map((one: string[]): number => one.length);
    const heights: number[] = measure(grid.rows, naturals(grid.rows, areas.map((a: Area): number => a.row), areas.map((a: Area): number => a.rows), needs, 0), height, 1);
    remember(`${columns}x${height}`, areas.flatMap((a: Area, i: number): string[] => [`alto ${a.name}=${spanOf(heights, a.row, a.rows, 0)}`, ...(natural[i] ? [`ancho ${a.name}=${painted(self.children[i]).width}`] : [])]));
    let out: string[] = [];
    for (let y = 0; y < height; y++) out.push("");
    // De izquierda a derecha; lo que falte hasta cada una son espacios.
    for (let c = 0; c < widths.length; c++) {
      const x: number = startOf(widths, c, gap);
      for (let i = 0; i < areas.length; i++) {
        if (areas[i].col != c) continue;
        const top: number = startOf(heights, areas[i].row, 0);
        const room: number = spanOf(heights, areas[i].row, areas[i].rows, 0);
        const width: number = spanOf(widths, areas[i].col, areas[i].cols, gap);
        // De la conversación se ve el final, o `up` líneas antes; de la entrada, el recuadro.
        const mine: string[] = parts[i] == "view:message" ? ventanaDe(lines[i], room, up, width) : lines[i];
        const over: number = Math.max(0, mine.length - room);
        const first: number = parts[i] == "view:input" ? over : 0;
        for (let y = 0; y < room && top + y < height; y++) out[top + y] = fitWidth(out[top + y], x) + (first + y < mine.length ? fitWidth(mine[first + y], width) : " ".repeat(width));
      }
    }
    self.lines = out.map((line: string): string => fitWidth(line, columns));
    self.width = columns;
  });
}
