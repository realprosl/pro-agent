// WhatsApp: el agente lee lo que le escriben los números que tú digas, y contesta. La conexión la
// lleva otro proceso (bridge/main.ts); aquí están las órdenes, los permisos y el código QR.
//
//   boot:whatsapp, event:whatsapp    lanza el proceso, y lo que va contando
//   command:whatsapp                 /whatsapp: vincular, permitir números, cómo está
//   panel:float:whatsapp             la ventana con el código QR
//   tool:whatsapp                    JSON {"to", "text"} -> manda un mensaje
//   hook:tool.check                  solo se escribe sin preguntar a los números permitidos
//   start:whatsapp                   para la pantalla de inicio
//
// Nadie puede dar órdenes al agente hasta que se le permite. De los demás solo se avisa en
// pantalla: lo que escriben no llega al modelo.
import process from "estatic:process";
import { existsSync, writeFileSync, mkdirSync, rmSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { View, Color, BgColor, signal, theme, Column, Text } from "easy-tui/tui";
import { qrLines } from "whatsapp/src/qr";
import { record, parseTranscript, shellQuote, option } from "../common";
import { line, field } from "../views";
import { paintPanel, panelWidth, panelHeight } from "../panel";
import { whatsappFolder, linked, readText, digitsOf, allowedNumbers, unescapeField } from "../bridge/shared";

let state: string = "off";
let notify: boolean = true;
const code = signal<string>("");
const note = signal<string>("");

function headless(): boolean { return (process.env["PRO_AGENT_CHILD"] ?? "").length > 0; }

@dlexport("plugin_info") function info(): string { return "whatsapp\nboot:whatsapp,event:whatsapp,command:whatsapp,panel:float:whatsapp,tool:whatsapp,hook:tool.check,start:whatsapp\ncommand:whatsapp: hablar con el agente por WhatsApp\ntool:whatsapp: manda un mensaje de WhatsApp"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  notify = option(options, "whatsapp_notify", "on") != "off";
  return ok("");
}

@dlexport("plugin_schema") function schema(): string {
  if (headless()) return "";
  return "{\"name\":\"whatsapp\",\"description\":\"Manda un mensaje de WhatsApp en nombre del usuario. Úsala para contestar a los mensajes que te lleguen por WhatsApp, o si el usuario lo pide. El texto se ve en un móvil: breve y sin Markdown.\",\"parameters\":{\"type\":\"object\",\"properties\":{\"to\":{\"type\":\"string\",\"description\":\"número con prefijo de país, p. ej. +34600111222\"},\"text\":{\"type\":\"string\"}},\"required\":[\"to\",\"text\"]}}";
}

// --- El proceso ---

// Está junto a pro-agent. Espera a que haga falta y a que ningún otro pro-agent lo tenga.
// `again` es para que uno que se cae nada más empezar no se lance sin parar.
function start(again: boolean): string {
  const program = spawnSync("/bin/sh", ["-c", "dirname \"$(readlink -f /proc/$PPID/exe)\""]);
  const bridge: string = process.env["PRO_AGENT_WHATSAPP_BRIDGE"] ?? program.stdout.trim() + "/whatsapp-bridge";
  const folder: string = shellQuote(whatsappFolder());
  return record("run", "whatsapp\n" + (again ? "sleep 1\n" : "") + "mkdir -p " + folder + " && chmod 700 " + folder + " && cd " + folder + " || exit 1\n"
    + "while [ ! -e on ]; do sleep 1; done\n"
    + "exec 9>lock; flock -n 9 || { printf 'state\\tother\\n'; flock 9; }\n"
    + "exec " + shellQuote(bridge));
}

function person(chat: string, name: string): string { return (name.length > 0 ? name + " " : "") + "(+" + digitsOf(chat) + ")"; }
const kinds: string[][] = [["image", "una foto"], ["video", "un vídeo"], ["audio", "un audio"], ["document", "un documento"], ["sticker", "un sticker"], ["contact", "un contacto"], ["location", "una ubicación"], ["poll", "una encuesta"], ["reaction", "una reacción"], ["other", "algo que no se puede enseñar"]];
function described(kind: string, text: string): string {
  for (const pair of kinds) if (pair[0] == kind) return "[" + pair[1] + "]" + (text.length > 0 ? " " + text : "");
  return text;
}

function received(fields: string[]): string {
  const chat: string = unescapeField(fields[1]);
  const who: string = person(chat, unescapeField(fields[2]));
  const mine: boolean = fields[3] == "1";
  const kind: string = fields[4];
  const text: string = described(kind, unescapeField(fields[5]));
  const account: string = digitsOf(readText("state"));
  // Lo que tú escribes desde el móvil solo cuenta en el chat contigo mismo.
  const known: boolean = chat.endsWith("@s.whatsapp.net") && allowedNumbers().includes(digitsOf(chat)) && (mine == false || digitsOf(chat) == account);
  if (known && kind != "reaction") return record("send", "[WhatsApp de " + who + "] " + text + "\n\n(Contéstale con la herramienta whatsapp, a +" + digitsOf(chat) + ".)");
  return notify && mine == false ? record("notice", "WhatsApp de " + who + ": " + text) : "";
}

function heard(text: string): string {
  const fields: string[] = text.split("\t");
  if (fields[0] == "message" && fields.length == 6) return received(fields);
  if (fields[0] == "qr" && fields.length == 2) {
    state = "linking";
    note.set("");
    code.set(unescapeField(fields[1]));
    return record("refresh", "whatsapp");
  }
  if (fields[0] != "state" || fields.length != 2) return "";
  const before: string = state;
  state = unescapeField(fields[1]);
  code.set("");
  note.set(explain());
  const window: string = record("refresh", "whatsapp");
  if (state.startsWith("connected ")) return before == "linking" || before.startsWith("paired") || before.startsWith("connecting") ? window + record("notice", "WhatsApp conectado: +" + digitsOf(state)) : window;
  if (state.startsWith("closed") || state.startsWith("loggedout") || state.startsWith("error")) return window + record("error", "WhatsApp: " + explain());
  return window;
}

function rest(): string { const space: number = state.indexOf(" "); return space < 0 ? "" : state.substring(space + 1); }
function explain(): string {
  if (state.startsWith("connected ")) return "conectado como +" + digitsOf(state);
  if (state == "linking") return "esperando a que lo vincules con el móvil";
  if (state.startsWith("paired")) return "vinculado; preparando las claves…";
  if (state == "connecting") return "conectando…";
  if (state == "other") return "lo lleva otro pro-agent que tienes abierto";
  if (state == "off") return "apagado";
  return rest().length > 0 ? rest() : state;
}

// --- Órdenes ---

const usage: string = "/whatsapp link                 vincular con el móvil (código QR)\n/whatsapp allow +34600111222   este número puede hablar con el agente\n/whatsapp deny +34600111222    ya no puede\n/whatsapp image                abre el código QR como imagen\n/whatsapp off · on             desconectar y volver a conectar\n/whatsapp unlink               desvincular y borrar las claves";

function write(name: string, text: string): boolean {
  mkdirSync(whatsappFolder(), { recursive: true });
  spawnSync("chmod", ["700", whatsappFolder()]);
  return writeFileSync(whatsappFolder() + "/" + name, text).isOk();
}
function saveAllowed(numbers: string[], text: string): Result<string> {
  return write("allowed", numbers.map((one: string): string => one + "\n").join("")) ? ok("done\n" + text) : err<string>("no se puede escribir en " + whatsappFolder());
}

function command(text: string, values: string[]): Result<string> {
  const space: number = text.indexOf(" ");
  const action: string = space < 0 ? text : text.substring(0, space);
  const digits: string = digitsOf(space < 0 ? "" : text.substring(space + 1));
  if (action.length == 0) {
    const numbers: string[] = allowedNumbers();
    return ok("done\nWhatsApp: " + explain() + "\nPueden hablar con el agente: " + (numbers.length == 0 ? "nadie" : numbers.map((one: string): string => "+" + one).join(", ")) + "\n" + usage);
  }
  if (action == "link" || action == "on") {
    if (write("on", "") == false) return err<string>("no se puede escribir en " + whatsappFolder());
    if (action == "on") return ok("done\nConectando…");
    if (state == "off" || state.startsWith("loggedout") || state.startsWith("closed")) { state = "connecting"; note.set("pidiendo el código…"); }
    else note.set(explain());
    return ok("open\nwhatsapp");
  }
  if (action == "off") { rmSync(whatsappFolder() + "/on"); return ok("done\nDesconectado. La cuenta sigue vinculada: /whatsapp on"); }
  if (action == "unlink") {
    if (linked() == false) return err<string>("está apagado: /whatsapp on, y luego unlink. O desvincúlalo desde el móvil");
    return write("unlink", "") ? ok("done\nDesvinculando…") : err<string>("no se puede escribir en " + whatsappFolder());
  }
  if (action == "allow" || action == "deny") {
    if (digits.length < 7 || digits.length > 15) return err<string>("falta el número con el prefijo del país: /whatsapp " + action + " +34600111222");
    const others: string[] = allowedNumbers().filter((one: string): boolean => one != digits);
    if (action == "deny") return saveAllowed(others, "+" + digits + " ya no puede hablar con el agente");
    return saveAllowed([...others, digits], "+" + digits + " puede hablar con el agente: lo que escriba le llega como si lo escribieras tú aquí. Los permisos para escribir ficheros o ejecutar se siguen preguntando en esta pantalla");
  }
  if (action == "image") {
    if (existsSync(whatsappFolder() + "/qr.svg") == false) return err<string>("ahora no hay código: /whatsapp link");
    if (values.length == 1) return ok("exec\n10\nxdg-open " + shellQuote(whatsappFolder() + "/qr.svg") + " >/dev/null 2>&1");
    return values[1].startsWith("0\n") ? ok("done\nAbierto. Caduca en unos segundos: si no vale, otra vez") : err<string>("ábrelo tú: " + whatsappFolder() + "/qr.svg");
  }
  return err<string>(usage);
}

// Claro sobre oscuro, sea cual sea el tema: con otros colores hay móviles que no lo leen.
function Codigo(): View {
  const t = theme();
  if (code.get().length == 0) return Column({}, Text(note.get()), Text("esc cierra", { color: t.muted }));
  const rows: string[] = qrLines(code.get());
  const width: number = rows.length > 0 ? rows.length * 2 : 0;
  if (panelWidth.get() < width || panelHeight.get() < rows.length + 1) {
    return Column({},
      Text(`El código no cabe: hacen falta ${width} columnas y ${rows.length + 3} filas.`),
      Text("Agranda la ventana o reduce la letra, o ciérralo y escribe /whatsapp image", { color: t.muted }));
  }
  return Column({},
    ...rows.map((row: string): View => Text(row, { color: Color.SLATE_50, bgcolor: BgColor.SLATE_950 })),
    Text("WhatsApp > Dispositivos vinculados > Vincular un dispositivo", { color: t.muted }));
}

// --- La herramienta ---

// "allow" no hace falta: lo permitido sigue las reglas de siempre (confirm, /permissions).
function check(args: string): string {
  const to: string = digitsOf(field(args, "to"));
  // Apagado no puede salir nada: lo dirá la herramienta.
  return linked() == false || allowedNumbers().includes(to) ? "pass" : "ask\nva a escribir por WhatsApp a +" + to + ", que no está en los permitidos";
}

// Deja el mensaje para el otro proceso y espera su respuesta.
function send(to: string, text: string): string {
  const out: string = shellQuote(whatsappFolder() + "/out");
  const id: string = numberToString(Date.now()) + "-" + numberToString(process.pid);
  return "exec\n75\ncd " + out + " && ! flock -n ../lock true || { echo 'WhatsApp no está en marcha: /whatsapp on'; exit 1; }\n"
    + "printf '%s\\n%s' " + shellQuote("+" + digitsOf(to)) + " " + shellQuote(text) + " >" + id + ".tmp && mv " + id + ".tmp " + id + ".req\n"
    + "i=0; while [ ! -e " + id + ".res ]; do i=$((i+1)); [ $i -lt 350 ] || { rm -f " + id + ".req; echo 'WhatsApp no contesta; el mensaje no ha salido o no se sabe'; exit 1; }; sleep 0.2; done\n"
    + "r=$(cat " + id + ".res); rm -f " + id + ".res; case $r in ok*) echo enviado;; *) echo \"${r#error }\"; exit 1;; esac";
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "boot:whatsapp") return ok(start(false));
  if (service == "event:whatsapp") {
    if (payload.startsWith("line\n")) return ok(heard(payload.substring(5)));
    const problem: string = payload.substring(5).trim();
    // Lo que no se arregla reintentando espera a otro /whatsapp on.
    if (state.startsWith("closed") || state.startsWith("error") || problem.length > 0) rmSync(whatsappFolder() + "/on");
    return ok((problem.length > 0 ? record("error", "WhatsApp: " + problem) : "") + start(true));
  }
  if (service == "start:whatsapp") return ok(linked() ? "whatsapp: /whatsapp" : "");
  if (service == "panel:float:whatsapp") return ok(paintPanel("WhatsApp", Codigo, payload));
  if (service == "hook:tool.check") {
    const parsed = parseTranscript(payload);
    if (parsed.isOk() == false) return err<string>(parsed.error());
    return ok(parsed.value().contents[0] == "whatsapp" ? check(parsed.value().contents[1]) : "pass");
  }
  if (service == "command:whatsapp") {
    const parsed = parseTranscript(payload);
    return parsed.isOk() ? command(parsed.value().contents[0].trim(), parsed.value().contents) : err<string>(parsed.error());
  }
  if (service == "tool:whatsapp") {
    const to: string = field(payload, "to");
    const text: string = field(payload, "text");
    if (digitsOf(to).length < 7 || text.trim().length == 0) return err<string>("hacen falta to (un número con prefijo) y text");
    if (linked() == false) return err<string>("WhatsApp está apagado; el usuario puede vincularlo con /whatsapp link");
    return ok(send(to, text));
  }
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  if (service == "tool:whatsapp") return field(payload, "text").length == 0 ? ok("") : ok(line("title", "whatsapp a " + field(payload, "to")) + line("plain", field(payload, "text")));
  return ok(payload.split("\n").map((text: string, i: number): string => line(i == 0 ? "title" : "dim", text)).join(""));
}
