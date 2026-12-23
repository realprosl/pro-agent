// Los paneles de los plugins. Un plugin declara "panel:<sitio>:<nombre>", con el sitio que
// prefiere: right (la barra) o bottom (encima de la entrada). La persona puede cambiarlo con
// `option panel_<nombre> right|bottom|off`. El tercero, float, es una ventana encima de todo:
// solo se ve cuando el plugin la abre, y entonces recibe las teclas ("key=…" al final de la
// carga). Escape la cierra siempre.
//
// En el navegador, si el plugin tiene vista "html" para su ventana se usa esa: registros item
// ("<cuál>\n<html>") y line. Al pulsar uno le llega "press=<cuál>", como una tecla.
//
// El tamaño lo pone el core, que es quien sabe qué más hay en la pantalla: le pasa
// "width=…\nheight=…" (el alto, como mucho) y el plugin devuelve registros title y buffer,
// las líneas ya pintadas. Sin líneas, el panel no se ve. Se le vuelve a pedir cuando cambia
// su tamaño o cuando avisa él con un registro refresh (ver actions.ts).
import { Key, Signal, signal } from "easy-ui/ui";
import { fitWidth, visibleWidth } from "easy-ui/lib/ansi";
import { parseTranscript, record } from "../common";
import { callService, panelOption, pluginViewOf, servicesOf, tellCatalog } from "./registry";
import { cleanBuffer } from "./wrap";

export interface Panel {
  id: number;
  name: string;
  service: string;
  place: string;
  title: Signal<string>;
  lines: Signal<string[]>;
  /** Lo que ocupa con su borde; 0 si no se ve. */
  rows: Signal<number>;
}

export interface Room { width: number; height: number; }

const nothing: Panel[] = [];
const noLines: string[] = [];
export const panels = signal<Panel[]>(nothing);
let nextId: number = 0;
let right: Room = { width: 0, height: 0 };
let bottom: Room = { width: 0, height: 0 };
let float: Room = { width: 0, height: 0 };
// Con una matriz: qué paneles están en ella y cuánto tienen. Los demás no se ven.
let gridded: boolean = false;
let inGrid: string[] = [];
let gridRooms: Room[] = [];
const nowhere: Room = { width: 0, height: 0 };
function roomOf(panel: Panel): Room {
  if (panel.place == "float") return float;
  if (gridded) return inGrid.includes(panel.service) ? gridRooms[inGrid.indexOf(panel.service)] : nowhere;
  return panel.place == "right" ? right : bottom;
}
/** El nombre de la ventana abierta, o "". */
export const openWindow = signal<string>("");

function create(service: string): Panel {
  const parts: string[] = service.split(":");
  const name: string = parts.slice(1).join(":");
  const wanted: string = panelOption(name);
  // Una ventana no es un panel: solo se puede quitar, no llevarla a otro sitio.
  const fixed: boolean = parts[0] == "float" ? wanted != "off" : wanted != "right" && wanted != "bottom" && wanted != "off";
  nextId = nextId + 1;
  return { id: nextId, name: name, service: "panel:" + service, place: fixed ? parts[0] : wanted, title: signal<string>(name), lines: signal<string[]>(noLines), rows: signal<number>(0) };
}

// Al arrancar y cada vez que se pone o se quita un plugin.
export function syncPanels(): void {
  tellCatalog();
  const found: Panel[] = servicesOf("panel:").map(create);
  panels.set(found.filter((p: Panel): boolean => p.place == "right" || p.place == "bottom" || p.place == "float"));
  if (windowPanels().length == 0) openWindow.set("");
}

// `extra` es "key=<una tecla tal como llega del terminal>", "press=<cuál>" o "". Devuelve los registros que no son del
// dibujo: lo que el plugin pide que se haga.
function paint(panel: Panel, extra: string): string {
  const room: Room = roomOf(panel);
  if (room.width < 10 || room.height < 1) { panel.rows.set(0); return ""; }
  const reply = callService(panel.service, `width=${room.width}\nheight=${room.height}` + (extra.length > 0 ? "\n" + extra : ""));
  let others: string = "";
  const parsed = parseTranscript(reply.isOk() ? reply.value() : "");
  const kinds: string[] = parsed.isOk() ? parsed.value().roles : [];
  const values: string[] = parsed.isOk() ? parsed.value().contents : [];
  let text: string = reply.isOk() ? "" : "error: " + reply.error();
  if (parsed.isOk() == false) text = "error: el panel no devuelve registros";
  for (let i = 0; i < kinds.length; i++) {
    if (kinds[i] == "title") panel.title.set(cleanBuffer(values[i]).split("\n")[0]);
    else if (kinds[i] == "buffer") text = values[i];
    else others = others + record(kinds[i], values[i]);
  }
  const cut: string[] = text.length == 0 ? [] : cleanBuffer(text).split("\n").slice(0, room.height);
  // Una ventana mide lo que su contenido; un panel, todo el ancho.
  const width: number = panel.place == "float" ? Math.min(room.width, cut.reduce((most: number, one: string): number => Math.max(most, visibleWidth(one)), 0)) : room.width;
  const lines: string[] = cut.map((one: string): string => fitWidth(one, width));
  panel.lines.set(lines);
  panel.rows.set(lines.length == 0 ? 0 : lines.length + 2);
  return others;
}

// El tamaño que toca en cada sitio, sin contar el borde.
export function layoutPanels(rightWidth: number, rightHeight: number, bottomWidth: number, bottomHeight: number, floatWidth: number, floatHeight: number): void {
  right = { width: rightWidth, height: rightHeight };
  bottom = { width: bottomWidth, height: bottomHeight };
  float = { width: floatWidth, height: floatHeight };
  gridded = false;
  repaint();
}

/** Lo mismo con una matriz: `services` son los paneles que tienen sitio en ella. */
export function layoutGrid(services: string[], rooms: Room[], window: Room): void {
  inGrid = services;
  gridRooms = rooms;
  float = window;
  gridded = true;
  repaint();
}

function repaint(): void { for (const panel of panels.peek()) { if (panel.place != "float" || panel.name == openWindow.peek()) paint(panel, ""); } }

export function refreshPanel(name: string): void {
  for (const panel of panels.peek()) { if (panel.name == name && (panel.place != "float" || openWindow.peek() == name)) paint(panel, ""); }
}

// Las líneas que ocupan los de un sitio. Suscribe a quien lo lee.
export function panelRows(place: string): number {
  return panels.get().filter((p: Panel): boolean => p.place == place).reduce((sum: number, p: Panel): number => sum + p.rows.get(), 0);
}

// La ventana abierta: una como mucho.
export function windowPanels(): Panel[] { return panels.get().filter((p: Panel): boolean => p.place == "float" && p.name == openWindow.get()); }

// Devuelve false si el plugin no tiene ventana o la persona la ha quitado.
export function showWindow(name: string): boolean {
  for (const panel of panels.peek()) {
    if (panel.place != "float" || panel.name != name) continue;
    openWindow.set(name);
    paint(panel, "");
    return true;
  }
  return false;
}

export function closeWindow(name: string): void { if (name.length == 0 || openWindow.peek() == name) openWindow.set(""); }

// Manda una tecla a la ventana y devuelve lo que pide el plugin.
export function typeInWindow(key: Key): string {
  const raw: string = rawKey(key);
  const open: Panel[] = panels.peek().filter((p: Panel): boolean => p.place == "float" && p.name == openWindow.peek());
  return raw.length == 0 || open.length == 0 ? "" : paint(open[0], "key=" + raw);
}

/** Lo mismo al pulsar algo de su vista en HTML. */
export function pressInWindow(at: number): string {
  const open: Panel[] = panels.peek().filter((p: Panel): boolean => p.place == "float" && p.name == openWindow.peek());
  return open.length == 0 ? "" : paint(open[0], "press=" + numberToString(at));
}

/** La vista en HTML de una ventana, o "". */
export function windowHtml(panel: Panel): string { return pluginViewOf(panel.service, "html", `width=${float.width}\nheight=${float.height}`); }

const named: string[][] = [["up", "A"], ["down", "B"], ["right", "C"], ["left", "D"], ["home", "H"], ["end", "F"]];
const numbered: string[][] = [["insert", "2"], ["delete", "3"], ["pageup", "5"], ["pagedown", "6"]];

// La tecla como la manda un terminal, que es lo que entiende el easy-tui del plugin.
export function rawKey(key: Key): string {
  const esc: string = String.fromCharCode(27);
  const alt: string = key.alt ? esc : "";
  if (key.name == "paste") return esc + "[200~" + cleanBuffer(key.ch).replaceAll(esc, "") + esc + "[201~";
  if (key.name == "char" || key.name == "space") return alt + key.ch;
  if (key.name == "enter") return alt + "\r";
  if (key.name == "backspace") return alt + String.fromCharCode(127);
  const modifier: number = key.ctrl ? (key.shift ? 6 : 5) : key.alt ? 3 : key.shift ? 2 : 1;
  for (const pair of named) { if (pair[0] == key.name) return esc + "[" + (modifier == 1 ? "" : "1;" + numberToString(modifier)) + pair[1]; }
  for (const pair of numbered) { if (pair[0] == key.name) return esc + "[" + pair[1] + (modifier == 1 ? "" : ";" + numberToString(modifier)) + "~"; }
  // ctrl+c no llega hasta aquí: sale de pro-agent.
  if (key.ctrl && key.name.length == 1) { const code: number = key.name.charCodeAt(0) - 96; return code > 0 && code < 27 && code != 3 ? String.fromCharCode(code) : ""; }
  return "";
}
