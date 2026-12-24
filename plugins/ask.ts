// La pregunta antes de escribir o ejecutar. Solo pregunta: qué se pregunta y qué pasa con la respuesta
// es cosa del núcleo, y sin nadie que pregunte no se permite. Cada respuesta dice a qué pregunta contesta: con el terminal y la
// web abiertos, la de una que ya no está no puede valer para la siguiente.
import { View, theme, FILL, Box, Column, Row, Text, Empty } from "easy-ui/tui";
import { record } from "../common";
import { Payload, box, button, draw, row } from "../piece";
import { plain } from "../tui/wrap";
import { Vista } from "../vistas/registros";
import { Recortado } from "../vistas/dibujo";
import { Icono, iconState } from "../vistas/icono";

@dlexport("plugin_info") function info(): string { return "ask\nview:ask\nview:ask: pregunta antes de escribir o ejecutar"; }

// Las respuestas, en el orden de los botones. "s" también es sí.
const choices: string[] = ["y", "n", "esc", "a", "p"];

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service != "view:ask") return err<string>("servicio desconocido: " + service);
  const data: Payload = new Payload(payload);
  const key: string = data.has("press") ? choices[data.count("press")] : data.text("key") == "s" ? "y" : data.text("key");
  return ok(key == "esc" ? record("cancel", data.text("id")) : record("answer", data.text("id") + "\n" + key));
}

function rulesOf(data: Payload): string[] { return data.text("rules").split("\n").filter((r: string): boolean => r.length > 0); }

// Qué se pregunta, y por qué.
function Pregunta(data: Payload): View {
  const t = theme();
  const tool: string = data.text("tool");
  const reason: string = data.text("reason");
  const rows: number = data.flag("expanded") ? Math.max(3, data.count("height") - 10) : 6;
  return Column({ width: FILL },
    Text(`¿Permitir ${tool}?`, { color: t.warning, bold: true }),
    Recortado({ max: rows, before: "  … ", after: "líneas más (ctrl+o para verlas)", warn: true },
      Row({ gap: 0 }, Text("  "), Vista(data.text("view"), `${tool} ${data.text("args")}`))),
    reason.length > 0 ? Text(`Ojo: ${plain(reason)}`, { color: t.danger, wrap: true }) : Empty());
}

// Qué se permitiría con "siempre".
function Reglas(rules: string[]): View { return Text(`→ ${plain(rules.join(" y "))}`, { color: theme().muted, wrap: true }); }

function Tecla(key: string, what: string): View {
  return Row({ gap: 1 }, Text(`[${key}]`, { color: theme().warning, bold: true }), Text(what));
}

function Terminal(data: Payload): View {
  const rules: string[] = rulesOf(data);
  return Column({ width: data.count("width") },
    Box({ width: FILL, borderColor: theme().warning },
      Row({ gap: 0 },
        Icono(iconState(data)), Text(" "),
        Column({ width: FILL },
          Pregunta(data),
          Row({ gap: 2 }, Tecla("y", "sí"), Tecla("n", "no"), Tecla("esc", "cancelar")),
          rules.length == 0 ? Empty() : Row({ gap: 2 }, Text("siempre:"), Tecla("a", "en esta sesión"), Tecla("p", "en este proyecto")),
          rules.length == 0 ? Empty() : Reglas(rules)))));
}

// En el navegador, botones; las teclas también valen.
function html(payload: string): string {
  const data: Payload = new Payload(payload);
  const rules: string[] = rulesOf(data);
  const always: string = rules.length == 0 ? "" : row(draw("html", () => Text("siempre:")) + button(3, "neutral", "en esta sesión") + button(4, "neutral", "en este proyecto")) + draw("html", () => Reglas(rules));
  return box("permiso", "", "",
    draw("html", () => { const own: Payload = new Payload(payload); return Row({ gap: 1 }, Icono(iconState(own)), Pregunta(own)); })
    + row(button(0, "success", "sí") + button(1, "danger", "no") + button(2, "neutral", "cancelar"))
    + always);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (service != "view:ask") return ok("");
  return ok(record("keys", "y s n a p") + (surface == "html" ? html(payload) : draw(surface, () => { const data: Payload = new Payload(payload); return Terminal(data); })));
}
