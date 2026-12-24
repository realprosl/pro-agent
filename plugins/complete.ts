// El autocompletado: las órdenes que se ofrecen al poner "/", y la lista donde se enseña todo lo
// que se puede poner (también lo de otros plugins: modelos, skills, ficheros…). Servicios:
//
//   complete:commands   la lógica: lo que se lleva escrito -> las órdenes que encajan
//   complete:list       la vista: cómo se ve la lista, en el terminal y en el navegador
//
// Son independientes. Para cambiar uno, o los dos, basta con cargar otro plugin que lo ofrezca:
// manda el último, y al quitarlo vuelve este. Ver «Escribir un plugin» en el README.
import { View, Color, theme, visibleWidth, Column, Fit, Row, Text } from "easy-tui/tui";
import { parseTranscript, record } from "../common";
import { escapeHtml } from "../views";
import { Item, listItems, listMarked, paintList, panelHeight, panelWidth, readList } from "../panel";

@dlexport("plugin_info") function info(): string { return "complete\ncomplete:commands,complete:list\ncomplete:commands: enseña las órdenes al escribir /"; }

// --- La lógica ---

// Las que empiezan por lo escrito.
function commands(typed: string, all: string[]): string {
  if (typed.startsWith("/") == false || typed.includes(" ")) return "";
  const fits: string[] = all.filter((one: string): boolean => one.startsWith(typed));
  // La que ya está entera va delante de las que siguen: /model antes que /models.
  const whole = (one: string): boolean => one.split("\n")[0] == typed;
  return [...fits.filter((one: string): boolean => whole(one)), ...fits.filter((one: string): boolean => whole(one) == false)]
    .map((one: string): string => {
      const parts: string[] = one.split("\n");
      return record("run", parts[0] + "\n" + parts[0] + " \n" + parts[1]);
    }).join("");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service != "complete:commands") return err<string>("servicio desconocido: " + service);
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const roles: string[] = parsed.value().roles;
  return ok(commands(parsed.value().contents[0], parsed.value().contents.filter((text: string, i: number): boolean => roles[i] == "command")));
}

// --- La vista ---

// Las que caben, dejando una línea para las teclas; si no caben todas, las de alrededor de la marcada.
function room(): number { return Math.min(listItems.get().length, Math.max(1, panelHeight.get() - 1)); }
function first(): number { return Math.max(0, Math.min(listMarked.get() - Math.floor(room() / 2), listItems.get().length - room())); }

function hint(tab: string): string {
  const count: number = listItems.get().length;
  return (count > room() ? `${count} en total · ` : "") + `↑↓ mueve · ${tab}enter elige · esc cierra`;
}

function Lista(): View {
  const all: Item[] = listItems.get();
  const from: number = first();
  const widest: number = Math.min(Math.max(24, Math.floor(panelWidth.get() / 2)), all.reduce((most: number, one: Item): number => Math.max(most, visibleWidth(one.label)), 0));
  return Column({ width: panelWidth.get() },
    ...all.slice(from, from + room()).map((one: Item, i: number): View => Opcion(one, from + i == listMarked.get(), widest)),
    Text("  " + hint("tab completa · "), { color: Color.SLATE_500 }));
}

function Opcion(one: Item, marked: boolean, label: number): View {
  const t = theme();
  return Row({ gap: 2 },
    Fit({ width: label + 2 }, Text(`${marked ? "›" : " "} ${one.label}`, { color: marked ? t.primary : t.fg, bold: marked })),
    Fit({ width: Math.max(1, panelWidth.get() - label - 4) }, Text(one.detail, { color: t.muted })));
}

// En el navegador el tabulador es suyo: allí se pulsa.
function html(): string {
  const from: number = first();
  return listItems.get().slice(from, from + room()).map((one: Item, i: number): string => {
    const marked: boolean = from + i == listMarked.get();
    return record("item", numberToString(from + i) + "\n<div class=\"sugerencia" + (marked ? " elegida" : "") + "\"><b>" + escapeHtml(one.label) + "</b><span>" + escapeHtml(one.detail) + "</span></div>");
  }).join("") + record("line", "<small>" + escapeHtml(hint("")) + "</small>");
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (service != "complete:list") return ok("");
  if (surface == "html") { readList(payload); return ok(html()); }
  return ok(surface == "terminal" ? paintList(Lista, payload, (row: number): number => row < room() ? first() + row : -1) : "");
}
