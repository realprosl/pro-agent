// Una lista para elegir con las flechas (o pulsando, en el navegador), en el sitio de la entrada: el
// modelo, qué micrófono, si se instala un plugin…
import { View, theme, visibleWidth, FILL, Box, Column, Fit, Row, Text } from "easy-ui/tui";
import { record } from "../common";
import { Payload, box, draw, drawHtml } from "../piece";
import { clase } from "../vistas/estilos";

interface Option { label: string; detail: string; }

@dlexport("plugin_info") function info(): string { return "choose\nview:choice\nview:choice: listas para elegir"; }

function optionsOf(data: constRef<Payload>): Option[] {
  return data.all("option").map((one: string): Option => {
    const eol: number = one.indexOf("\n");
    return { label: one.substring(0, eol), detail: one.substring(eol + 1) };
  });
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service != "view:choice") return err<string>("servicio desconocido: " + service);
  const data: Payload = new Payload(payload);
  const all: Option[] = optionsOf(data);
  const key: string = data.text("key");
  if (key == "up" || key == "down") return ok(record("move", key == "up" ? "-1" : "1"));
  const at: number = data.has("press") ? data.count("press") : data.count("position");
  // Con su nombre: la lista puede haber cambiado mientras se pulsaba.
  return ok(at < all.length ? record("choose", numberToString(at) + "\n" + all[at].label) : "");
}

const help: string = "↑↓ mueve · enter elige · esc cierra";

function Opcion(o: Option, chosen: boolean, label: number): View {
  const t = theme();
  return Row({ gap: 2, style: clase(chosen ? "opcion elegida" : "opcion") },
    Fit({ width: label + 2 }, Text(`${chosen ? "›" : " "} ${o.label}`, { color: chosen ? t.primary : t.fg, bold: chosen })),
    Fit({ width: FILL }, Text(o.detail, { color: t.muted })));
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (service != "view:choice") return ok("");
  const data: Payload = new Payload(payload);
  const all: Option[] = optionsOf(data);
  const at: number = data.count("position");
  const width: number = data.count("width");
  const title: string = data.text("title");
  // Si no caben todas, las de alrededor de la elegida.
  const rows: number = Math.max(3, data.count("height") - 12);
  const first: number = Math.max(0, Math.min(at - Math.floor(rows / 2), all.length - rows));
  const label: number = Math.min(Math.max(24, Math.floor(width / 2)), all.reduce((most: number, o: Option): number => Math.max(most, visibleWidth(o.label)), 0));
  const shown: Option[] = all.slice(first, first + rows);
  const keys: string = record("keys", "up down enter");
  if (surface == "html") {
    return ok(keys + box("eleccion", title, help, shown.map((o: Option, i: number): string => record("item", numberToString(first + i) + "\n" + drawHtml(() => Opcion(o, first + i == at, label)))).join("")));
  }
  return ok(keys + draw(surface, () => Column({ width: width },
    Box({ width: FILL, focused: true, title: title, footer: help }, ...shown.map((o: Option, i: number): View => Opcion(o, first + i == at, label))))));
}
