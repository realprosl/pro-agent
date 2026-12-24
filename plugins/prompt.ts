// La entrada: el recuadro donde se escribe, con su historial y los mensajes de varias líneas. El núcleo le
// da cada tecla (raw, tal como llega del terminal) y ella responde lo que hay que hacer:
//
//   draft / above   lo escrito, y las líneas ya escritas de un mensaje de varias
//   submit          un mensaje o una orden      quiet      texto para el que no se ofrece nada
//   clipboard       pega del portapapeles       detach     quita el último adjunto      dictate   el micrófono
//
// En el navegador el campo es del núcleo (registro field), que necesita uno de verdad.
import { View, component, keepAlive, signal, theme, useKey, visibleWidth, render, flush, sendInput, FILL, Box, Column, Row, Text, TextInput } from "easy-ui/tui";
import { sliceVisible } from "easy-ui/lib/ansi";
import { record } from "../common";
import { Payload, box, draw, drawHtml, row, useAgentTheme } from "../piece";
import { Icono, iconState } from "../vistas/icono";

@dlexport("plugin_info") function info(): string { return "prompt\nview:input\nview:input: donde se escribe"; }

const none: string[] = [];
const hint: string = "escribe una petición o /help";
const draft = signal<string>("");
const above = signal<string[]>(none);
// Lo demás que manda el núcleo: el modelo, la carpeta, los adjuntos…
const given = signal<string>("");
let history: string[] = [];
let position: number = 0;
let asked: string = "";
let mounted: boolean = false;

// Pasa lo escrito a las líneas de arriba y vacía el campo.
function newLine(line: string): void {
  above.set([...above.peek(), line]);
  draft.set("");
}

function send(typed: string): void {
  if (typed.endsWith("\\")) { newLine(typed.substring(0, typed.length - 1)); return; }
  const data: Payload = new Payload(given.peek());
  const all: string = [...above.peek(), typed].join("\n");
  if (all.trim().length == 0 && data.has("attached") == false) return;
  history = [...history, typed];
  position = history.length;
  above.set(none);
  draft.set("");
  asked = asked + record("submit", all.trim().length == 0 ? "Mira lo adjunto." : all);
}

function recall(delta: number): void {
  const next: number = position + delta;
  if (next < 0 || next > history.length) return;
  position = next;
  const text: string = next == history.length ? "" : history[next];
  // Recorriendo el historial, las flechas siguen siendo suyas.
  asked = asked + record("quiet", text);
  draft.set(text);
}

function shortcut(key: string): void {
  if (key == "up") recall(-1);
  else if (key == "down") recall(1);
  else if (key == "alt+enter") newLine(draft.peek());
  else if (key == "ctrl+v") asked = asked + record("clipboard", "");
  else if (key == "ctrl+x") asked = asked + record("detach", "");
}

function sync(data: constRef<Payload>, payload: string): void {
  given.set(payload);
  if (draft.peek() != data.text("draft")) draft.set(data.text("draft"));
  const lines: string[] = data.all("above");
  if (above.peek().join("\n") != lines.join("\n") || above.peek().length != lines.length) above.set(lines);
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service != "view:input") return err<string>("servicio desconocido: " + service);
  const data: Payload = new Payload(payload);
  sync(data, payload);
  asked = "";
  if (data.text("press") == "dictate") asked = record("dictate", "");
  else if (data.has("send")) send(data.text("send"));
  else if (data.has("key")) shortcut(data.text("key"));
  else if (data.has("raw")) { mountInput(); sendInput(data.text("raw")); }
  return ok(record("draft", draft.peek()) + above.peek().map((line: string): string => record("above", line)).join("") + asked);
}

// --- La vista ---

function mountInput(): void {
  if (mounted) return;
  mounted = true;
  useAgentTheme();
  render(Entrada);
}

function Adjuntos(files: string[]): View {
  return Column({},
    ...files.map((name: string): View => Text(`  ▣ ${name}`, { color: theme().accent })),
    ...(files.length == 0 ? none : ["    ctrl+x quita el último"]).map((text: string): View => Text(text, { color: theme().muted })));
}

function Anteriores(lines: string[]): View { return Column({}, ...lines.map((line: string): View => Text(`    ${line}`, { color: theme().muted }))); }

// Lo que va en el borde de arriba: el modelo a la izquierda y la carpeta a la
// derecha, recortada por delante (interesa el final) o fuera si no caben.
function cabecera(model: string, folder: string, width: number): string {
  const room: number = width - visibleWidth(model) - 4;
  if (room < 8) return model;
  const size: number = visibleWidth(folder);
  const path: string = size <= room ? folder : "…" + sliceVisible(folder, size - room + 1, size);
  return `${model} ${"─".repeat(width - visibleWidth(model) - visibleWidth(path) - 2)} ${path}`;
}

function Entrada(): View {
  const data: Payload = new Payload(given.get());
  const width: number = data.count("width");
  useKey("up", () => { shortcut("up"); });
  useKey("down", () => { shortcut("down"); });
  // alt+enter llega como alt más el carácter de retorno.
  useKey("alt+\r", () => { shortcut("alt+enter"); });
  useKey("alt+\n", () => { shortcut("alt+enter"); });
  useKey("ctrl+v", () => { shortcut("ctrl+v"); });
  useKey("ctrl+x", () => { shortcut("ctrl+x"); });
  // Sin el foco (está en un botón) no hay cursor.
  const field: View = data.flag("focused") ? keepAlive("campo", () => TextInput({ bind: draft, onSubmit: send, placeholder: hint })) : component("quieto", () => Text(draft.get().length > 0 ? draft.get() : hint, { color: draft.get().length > 0 ? theme().fg : theme().subtle }));
  return Column({ width: width },
    Adjuntos(data.all("attached")),
    component("anteriores", () => Anteriores(above.get())),
    Box({ width: FILL, focused: data.flag("focused"), title: cabecera(data.text("model"), data.text("folder"), width - 6) },
      Row({ gap: 0 }, Icono(iconState(data)), Text(" "), field)));
}

function html(payload: string): string {
  const data: Payload = new Payload(payload);
  const files: string[] = data.all("attached");
  const lines: string[] = data.all("above");
  const icon: string = iconState(data);
  // Siempre las mismas piezas, aunque estén vacías: si el campo cambia de sitio en la página, pierde el foco.
  return record("keys", "up down alt+enter ctrl+v ctrl+x")
    + record("line", files.length == 0 ? "" : drawHtml(() => Adjuntos(files)))
    + record("line", lines.length == 0 ? "" : drawHtml(() => Anteriores(lines)))
    + box("entrada", data.text("model"), data.text("folder"), row(draw("html", () => Icono(icon)) + record("field", hint) + (data.has("dictation") ? record("icon", "dictate\n🎤") : "") + record("files", "📎")));
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (service != "view:input") return ok("");
  if (surface == "html") return ok(html(payload));
  const data: Payload = new Payload(payload);
  sync(data, payload);
  mountInput();
  return ok(record("line", flush().join("\n")));
}
