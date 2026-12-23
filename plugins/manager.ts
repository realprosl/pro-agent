// El gestor de plugins: un botón al pie que abre una ventana con todos, y ahí se ponen y se
// quitan. También con ctrl+p. Servicios:
//
//   button:plugins        el botón
//   key:ctrl+p            lo mismo con el teclado
//   plugins:manager       los que hay, cada vez que cambian
//   panel:float:plugins   la ventana
import { View, theme, useKey, signal, visibleWidth, Column, Fit, Row, Text } from "easy-tui/tui";
import { parseInt } from "estatic:number";
import { option, parseTranscript, record } from "../common";
import { escapeHtml } from "../views";
import { paintPanel, panelHeight, panelWidth } from "../panel";

interface Entry { name: string; detail: string; on: boolean; }

const none: Entry[] = [];
const entries = signal<Entry[]>(none);
const marked = signal<number>(0);
// Lo que se ha pedido con la última tecla.
let asked: string = "";

@dlexport("plugin_info") function info(): string { return "manager\nbutton:plugins,key:ctrl+p,plugins:manager,panel:float:plugins\npanel:float:plugins: poner y quitar plugins"; }

function read(payload: string): void {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return;
  const roles: string[] = parsed.value().roles;
  entries.set(parsed.value().contents.map((one: string, i: number): Entry => {
    const eol: number = one.indexOf("\n");
    return { name: one.substring(0, eol), detail: one.substring(eol + 1), on: roles[i] == "on" };
  }));
  marked.set(Math.max(0, Math.min(marked.peek(), entries.peek().length - 1)));
}

function turn(at: number): string {
  if (at < 0 || at >= entries.peek().length) return "";
  const one: Entry = entries.peek()[at];
  return record(one.on ? "off" : "on", one.name);
}

// --- La ventana en el terminal ---

function Plugins(): View {
  const all: Entry[] = entries.get();
  const move = (delta: number): void => { marked.set((marked.peek() + delta + all.length) % all.length); };
  useKey("up", () => { move(-1); });
  useKey("down", () => { move(1); });
  useKey("enter", () => { asked = turn(marked.peek()); });
  useKey("space", () => { asked = turn(marked.peek()); });
  // Si no caben, las de alrededor de la marcada.
  const rows: number = Math.max(1, panelHeight.get() - 2);
  const from: number = Math.max(0, Math.min(marked.get() - Math.floor(rows / 2), all.length - rows));
  const widest: number = Math.min(24, all.reduce((most: number, one: Entry): number => Math.max(most, visibleWidth(one.name)), 0));
  return Column({ width: panelWidth.get() },
    ...all.slice(from, from + rows).map((one: Entry, i: number): View => Fila(one, from + i == marked.get(), widest)),
    Text(""),
    Text(`${summary()} · ↑↓ mueve · espacio pone o quita`, { color: theme().muted }));
}

function Fila(one: Entry, here: boolean, label: number): View {
  const t = theme();
  return Row({ gap: 1 },
    Text(here ? "›" : " ", { color: t.primary, bold: true }),
    Text(one.on ? "[✓]" : "[ ]", { color: one.on ? t.success : t.muted }),
    Fit({ width: label + 1 }, Text(one.name, { color: here ? t.primary : one.on ? t.fg : t.muted, bold: here })),
    Fit({ width: Math.max(1, panelWidth.get() - label - 8) }, Text(one.detail, { color: t.muted })));
}

function summary(): string {
  const all: Entry[] = entries.get();
  return `${all.filter((one: Entry): boolean => one.on).length} de ${all.length} puestos`;
}

// --- Y en el navegador ---

// Con div y no label: un label repite el clic en su casilla, y contaría dos veces.
function html(): string {
  return entries.peek().map((one: Entry, i: number): string => record("item", numberToString(i)
    + "\n<div class=\"plugin" + (i == marked.peek() ? " elegida" : "") + "\"><input type=\"checkbox\" tabindex=\"-1\" style=\"pointer-events:none\"" + (one.on ? " checked" : "") + "><b>" + escapeHtml(one.name) + "</b><span>" + escapeHtml(one.detail) + "</span></div>")).join("")
    + record("line", "<small>" + escapeHtml(summary()) + "</small>");
}

function windowOf(payload: string): string {
  asked = "";
  const press: string = option(payload, "press", "");
  if (press.length > 0) { marked.set(parseInt(press)); asked = turn(parseInt(press)); }
  const painted: string = paintPanel("plugins", Plugins, payload);
  return painted + asked;
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "button:plugins") return ok(payload == "press" ? record("open", "plugins") : "plugins");
  if (service == "key:ctrl+p") return ok(record("open", "plugins"));
  if (service == "plugins:manager") { read(payload); return ok(""); }
  if (service == "panel:float:plugins") return ok(windowOf(payload));
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  return ok(surface == "html" && service == "panel:float:plugins" ? html() : "");
}
