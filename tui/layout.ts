// La matriz de la configuración (grid.ts): qué parte de la pantalla es cada nombre. Sin matriz, o si está
// mal, vale el reparto de siempre (app.ts).
import { Area, Grid, Layout, emptyGrid, hole, parseLayout } from "./grid";
import { hasService, layoutLines, layoutWhere, pluginCatalog, pluginServices } from "./registry";

/** El nombre de los botones de los plugins, que no son de ninguno. */
export const buttonsName: string = "buttons";

let layout: Layout = { wide: emptyGrid(), narrow: emptyGrid(), below: 0 };

const parts: string[] = ["view:message", "view:input", "view:status", "view:footer", "view:agents", "panel:right:", "panel:bottom:"];

/** El servicio con el que un plugin ocupa su sitio, "buttons", o "" si no está puesto o no tiene. */
export function partOf(name: string): string {
  if (name == buttonsName) return buttonsName;
  const services: string[] = pluginServices(name);
  for (const part of parts) {
    const mine: string[] = services.filter((s: string): boolean => part.endsWith(":") ? s.startsWith(part) : s == part);
    if (mine.length > 0) return mine[0];
  }
  return "";
}

// Qué tiene de malo un nombre de la matriz.
function problemWith(name: string): string {
  if (name == buttonsName || partOf(name).length > 0) return "";
  const rows: string[] = pluginCatalog().filter((row: string): boolean => row.split("\t")[1] == name);
  if (rows.length == 0) return `no hay ningún plugin que se llame «${name}»`;
  // De uno quitado no se sabe: puede que lo tenga.
  if (rows[0].startsWith("off\t")) return "";
  const services: string[] = pluginServices(name);
  if (services.includes("view:ask") || services.includes("view:choice") || services.includes("complete:list")) return `«${name}» no tiene sitio propio: sale donde la entrada`;
  return services.includes("view:header") ? `«${name}» no se puede colocar: la cabecera del navegador va siempre arriba` : `«${name}» no enseña nada que se pueda colocar`;
}

/** Lee la matriz. Devuelve qué tiene mal, o "". */
export function loadLayout(): string {
  if (layoutLines().length == 0) return "";
  const read = parseLayout(layoutLines(), layoutWhere(), problemWith);
  if (read.isOk() == false) return read.error() + ". Se usa el reparto de siempre";
  layout = read.value();
  return "";
}

/** La matriz para una pantalla de `columns` columnas; ninguna si toca el reparto de siempre. */
export function gridAt(columns: number): Grid[] {
  const now: Grid = columns < layout.below ? layout.narrow : layout.wide;
  return now.columns.length == 0 ? [] : [now];
}

/** Si dos nombres son la misma parte (un plugin y el que lo sustituye), vale el primero. */
export function isFirst(grid: Grid, name: string): boolean {
  const part: string = partOf(name);
  return grid.areas.filter((a: Area): boolean => a.name != hole && partOf(a.name) == part)[0].name == name;
}

/** De estos plugins, los que tienen algo que enseñar pero no están en la matriz: no se ven. */
export function misplaced(names: string[]): string[] {
  const grid: Grid = layout.wide;
  if (grid.columns.length == 0) return [];
  const placed: string[] = grid.areas.filter((a: Area): boolean => a.name != hole).map((a: Area): string => partOf(a.name));
  return names.filter((name: string): boolean => partOf(name).length > 0 && hasService(partOf(name)) && placed.includes(partOf(name)) == false);
}
