// El reparto de la pantalla como una matriz: qué dice la configuración y cuánto mide cada cosa. Aquí
// solo hay cuentas; de dónde sale cada nombre y cómo se pinta está en layout.ts y componentes/rejilla.ts.
//
//   columns 1fr 32                      el ancho de cada columna
//   row 1fr   conversation agents       el alto de la fila y qué va en cada columna
//   row auto  prompt       prompt       repetido, ocupa las dos; "." es un hueco
//   narrow 80                           lo que sigue, con menos de 80 columnas
import { parseInt } from "estatic:number";

/** Un número fijo, "auto" (lo que ocupe) o "fr" (su parte de lo que sobre). */
export interface Size { kind: string; n: number; }
/** Un rectángulo de celdas. */
export interface Area { name: string; col: number; row: number; cols: number; rows: number; }
export interface Grid { columns: Size[]; rows: Size[]; areas: Area[]; }
/** Las dos matrices; sin columnas, no la hay. `below`: con cuántas columnas deja de usarse la primera. */
export interface Layout { wide: Grid; narrow: Grid; below: number; }

export const hole: string = ".";

export function emptyGrid(): Grid {
  const columns: Size[] = [];
  const rows: Size[] = [];
  const areas: Area[] = [];
  return { columns: columns, rows: rows, areas: areas };
}

function isDigits(text: string): boolean { return text.length > 0 && text.length < 5 && text.split("").every((c: string): boolean => c >= "0" && c <= "9"); }

// n es 0 si no se entiende.
function readSize(text: string): Size {
  if (text == "auto") return { kind: "auto", n: 1 };
  const fr: boolean = text.endsWith("fr");
  const digits: string = fr ? text.substring(0, text.length - 2) : text;
  return { kind: fr ? "fr" : "fixed", n: isDigits(digits) ? parseInt(digits) : 0 };
}

// Junta las celdas con el mismo nombre. Si no forman un rectángulo, su nombre queda en `bad`.
function readAreas(cells: string[][]): Result<Area[], string> {
  const out: Area[] = [];
  const names: string[] = [];
  for (const line of cells) { for (const name of line) { if (names.includes(name) == false) names.push(name); } }
  for (const name of names) {
    if (name == hole) {
      cells.forEach((line: string[], r: number): void => { line.forEach((cell: string, c: number): void => { if (cell == hole) out.push({ name: hole, col: c, row: r, cols: 1, rows: 1 }); }); });
      continue;
    }
    let left: number = 1000;
    let top: number = 1000;
    let right: number = -1;
    let bottom: number = -1;
    let found: number = 0;
    for (let r = 0; r < cells.length; r++) {
      for (let c = 0; c < cells[r].length; c++) {
        if (cells[r][c] != name) continue;
        found = found + 1;
        left = Math.min(left, c);
        right = Math.max(right, c);
        top = Math.min(top, r);
        bottom = Math.max(bottom, r);
      }
    }
    if (found != (right - left + 1) * (bottom - top + 1)) return err<Area[]>(name);
    out.push({ name: name, col: left, row: top, cols: right - left + 1, rows: bottom - top + 1 });
  }
  return ok(out);
}

function readGrid(columns: Size[], rows: Size[], cells: string[][]): Result<Grid, string> {
  const areas = readAreas(cells);
  if (areas.isOk() == false) return err<Grid>(`las celdas de ${areas.error()} no forman un rectángulo`);
  return ok({ columns: columns, rows: rows, areas: areas.value() });
}

/** Lee las líneas columns, row y narrow. `where` dice dónde está cada una; `problem`, qué tiene de malo un nombre ("" nada). */
export function parseLayout(lines: string[], where: string[], problem: (name: string) => string): Result<Layout, string> {
  let wide: Grid = emptyGrid();
  let below: number = 0;
  let columns: Size[] = [];
  let rows: Size[] = [];
  let cells: string[][] = [];
  for (let i = 0; i < lines.length; i++) {
    const at: string = where[i] + ": ";
    const words: string[] = lines[i].split(" ").filter((word: string): boolean => word.length > 0);
    if (words[0] == "narrow") {
      if (below > 0) return err<Layout>(at + "narrow solo puede salir una vez");
      if (words.length != 2 || isDigits(words[1]) == false || parseInt(words[1]) == 0) return err<Layout>(at + "se escribe «narrow 80»");
      if (columns.length > 0 && rows.length == 0) return err<Layout>(at + "falta alguna fila (row) antes de narrow");
      const read = readGrid(columns, rows, cells);
      if (read.isOk() == false) return err<Layout>(at + "antes de narrow, " + read.error());
      wide = read.value();
      below = parseInt(words[1]);
      columns = [];
      rows = [];
      cells = [];
      continue;
    }
    if (words[0] == "columns") {
      if (columns.length > 0) return err<Layout>(at + "columns solo puede salir una vez en cada matriz");
      columns = words.slice(1).map((word: string): Size => readSize(word));
      if (columns.length == 0) return err<Layout>(at + "faltan los anchos, p. ej. «columns 1fr 32»");
      for (let c = 0; c < columns.length; c++) { if (columns[c].n == 0) return err<Layout>(`${at}no se entiende el ancho «${words[c + 1]}»: un número, auto o 1fr`); }
      continue;
    }
    if (columns.length == 0) return err<Layout>(at + "antes de row va columns, con los anchos");
    if (words.length < 2) return err<Layout>(at + "se escribe «row <alto> <celdas>»");
    const size: Size = readSize(words[1]);
    if (size.n == 0) return err<Layout>(`${at}no se entiende el alto «${words[1]}»: un número, auto o 1fr`);
    const names: string[] = words.slice(2);
    if (names.length != columns.length) return err<Layout>(`${at}hay ${columns.length} ${columns.length == 1 ? "columna" : "columnas"} y ${names.length} ${names.length == 1 ? "celda" : "celdas"}`);
    for (const name of names) {
      const why: string = name == hole ? "" : problem(name);
      if (why.length > 0) return err<Layout>(at + why);
    }
    rows.push(size);
    cells.push(names);
  }
  const last: string = lines.length == 0 ? "" : where[lines.length - 1] + ": ";
  if ((columns.length > 0 || below > 0) && rows.length == 0) return err<Layout>(last + "falta alguna fila (row)");
  const read = readGrid(columns, rows, cells);
  if (read.isOk() == false) return err<Layout>(last + read.error());
  return ok(below > 0 ? { wide: wide, narrow: read.value(), below: below } : { wide: read.value(), narrow: emptyGrid(), below: 0 });
}

// --- Lo que no está ---

function without(sizes: Size[], at: number): Size[] { return sizes.filter((s: Size, i: number): boolean => i != at); }

// Quita la columna o la fila `at`.
function dropColumn(grid: Grid, at: number): Grid {
  return { columns: without(grid.columns, at), rows: grid.rows, areas: grid.areas
    .map((a: Area): Area => ({ name: a.name, col: a.col > at ? a.col - 1 : a.col, row: a.row, cols: a.col <= at && at < a.col + a.cols ? a.cols - 1 : a.cols, rows: a.rows }))
    .filter((a: Area): boolean => a.cols > 0) };
}
function dropRow(grid: Grid, at: number): Grid {
  return { columns: grid.columns, rows: without(grid.rows, at), areas: grid.areas
    .map((a: Area): Area => ({ name: a.name, col: a.col, row: a.row > at ? a.row - 1 : a.row, cols: a.cols, rows: a.row <= at && at < a.row + a.rows ? a.rows - 1 : a.rows }))
    .filter((a: Area): boolean => a.rows > 0) };
}

// ¿Comparten un lado entero? Entonces los dos juntos son otro rectángulo.
function touch(a: Area, b: Area): boolean {
  const beside: boolean = a.row == b.row && a.rows == b.rows && (a.col + a.cols == b.col || b.col + b.cols == a.col);
  const above: boolean = a.col == b.col && a.cols == b.cols && (a.row + a.rows == b.row || b.row + b.rows == a.row);
  return beside || above;
}
function join(a: Area, b: Area, name: string): Area {
  const col: number = Math.min(a.col, b.col);
  const row: number = Math.min(a.row, b.row);
  return { name: name, col: col, row: row, cols: Math.max(a.col + a.cols, b.col + b.cols) - col, rows: Math.max(a.row + a.rows, b.row + b.rows) - row };
}

/** La matriz sin lo que no está: su sitio es del vecino con el que comparta un lado entero, y una fila o una columna que se queda vacía no ocupa. */
export function settle(grid: Grid, shown: (name: string) => boolean): Grid {
  let out: Grid = grid;
  const here = (a: Area): boolean => a.name == hole || shown(a.name);
  for (let c = out.columns.length - 1; c >= 0; c--) { if (out.areas.some((a: Area): boolean => here(a) && a.col <= c && c < a.col + a.cols) == false) out = dropColumn(out, c); }
  for (let r = out.rows.length - 1; r >= 0; r--) { if (out.areas.some((a: Area): boolean => here(a) && a.row <= r && r < a.row + a.rows) == false) out = dropRow(out, r); }
  let left: Area[] = out.areas.filter((a: Area): boolean => here(a));
  let gone: Area[] = out.areas.filter((a: Area): boolean => here(a) == false);
  // Cada vuelta quita uno de los que faltan.
  for (let turn = gone.length; turn > 0; turn--) {
    let from: number = -1;
    let into: number = -1;
    for (let g = 0; g < gone.length && from < 0; g++) {
      const at: number = left.findIndex((a: Area): boolean => a.name != hole && touch(a, gone[g]));
      if (at >= 0) { from = g; into = at; }
    }
    if (from >= 0) {
      const grown: Area = join(left[into], gone[from], left[into].name);
      left = left.map((a: Area, i: number): Area => i == into ? grown : a);
      gone = gone.filter((a: Area, i: number): boolean => i != from);
      continue;
    }
    // Nadie puede quedarse con uno solo: quizá con dos juntos.
    for (let a = 0; a < gone.length && from < 0; a++) {
      const other: number = gone.findIndex((b: Area, i: number): boolean => i > a && touch(gone[a], b));
      if (other >= 0) { from = other; into = a; }
    }
    if (from < 0) break;
    const both: Area = join(gone[into], gone[from], gone[into].name);
    gone = gone.map((a: Area, i: number): Area => i == into ? both : a).filter((a: Area, i: number): boolean => i != from);
  }
  return { columns: out.columns, rows: out.rows, areas: left };
}

/** Con una fila más al final, de lado a lado. */
export function withRow(grid: Grid, name: string): Grid {
  return { columns: grid.columns, rows: [...grid.rows, { kind: "auto", n: 1 }], areas: [...grid.areas, { name: name, col: 0, row: grid.rows.length, cols: grid.columns.length, rows: 1 }] };
}

// --- Las medidas ---

/** Cuánto mide cada columna o cada fila. `natural` es lo que ocupan las auto; `least`, lo mínimo de una fr. */
export function measure(sizes: Size[], natural: number[], total: number, least: number): number[] {
  const out: number[] = sizes.map((s: Size, i: number): number => s.kind == "fixed" ? s.n : s.kind == "auto" ? natural[i] : 0);
  const parts: number = sizes.reduce((sum: number, s: Size): number => sum + (s.kind == "fr" ? s.n : 0), 0);
  const reserved: number = sizes.filter((s: Size): boolean => s.kind == "fr").length * least;
  // Si no cabe, cede lo que más ocupe.
  let used: number = out.reduce((sum: number, n: number): number => sum + n, 0);
  while (used + reserved > total && used > 0) {
    const biggest: number = out.indexOf(out.reduce((most: number, n: number): number => Math.max(most, n), 0));
    out[biggest] = out[biggest] - 1;
    used = used - 1;
  }
  let rest: number = Math.max(0, total - used);
  let left: number = parts;
  for (let i = 0; i < sizes.length; i++) {
    if (sizes[i].kind != "fr") continue;
    const share: number = Math.floor(rest * sizes[i].n / left);
    out[i] = share;
    rest = rest - share;
    left = left - sizes[i].n;
  }
  return out;
}

/** Desde dónde y cuánto, contando `gap` entre una y otra. */
export function spanOf(sizes: number[], from: number, many: number, gap: number): number {
  return sizes.slice(from, from + many).reduce((sum: number, n: number): number => sum + n, 0) + gap * Math.max(0, many - 1);
}
export function startOf(sizes: number[], from: number, gap: number): number { return sizes.slice(0, from).reduce((sum: number, n: number): number => sum + n + gap, 0); }

/** Cuánto necesita cada fila (o columna) auto, según lo que ocupa cada área. Lo que abarca varias solo pide si ninguna es fr. */
export function naturals(sizes: Size[], from: number[], many: number[], needs: number[], gap: number): number[] {
  const out: number[] = sizes.map((s: Size): number => s.kind == "fixed" ? s.n : 0);
  for (let i = 0; i < from.length; i++) { if (many[i] == 1 && sizes[from[i]].kind == "auto") out[from[i]] = Math.max(out[from[i]], needs[i]); }
  for (let i = 0; i < from.length; i++) {
    const mine: Size[] = sizes.slice(from[i], from[i] + many[i]);
    if (many[i] == 1 || mine.some((s: Size): boolean => s.kind == "fr")) continue;
    const last: number = mine.reduce((found: number, s: Size, at: number): number => s.kind == "auto" ? at : found, -1);
    if (last >= 0) out[from[i] + last] = out[from[i] + last] + Math.max(0, needs[i] - spanOf(out, from[i], many[i], gap));
  }
  return out;
}
