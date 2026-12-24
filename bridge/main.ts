// El proceso que está conectado a WhatsApp (build/whatsapp-bridge). Lo lanza el plugin y va
// aparte porque la conexión no puede parar la pantalla. Ver bridge/shared.ts.
import process from "estatic:process";
import { existsSync, readFileSync, writeFileSync, renameSync, rmSync, readdirSync, mkdirSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { WhatsApp, WhatsAppEvent, Message, qrRows } from "whatsapp/whatsapp";
import { whatsappFolder, linked, escapeField } from "./shared";

const folder: string = whatsappFolder();

function put(name: string, text: string): void {
  if (writeFileSync(folder + "/" + name + ".tmp", text).isOk()) renameSync(folder + "/" + name + ".tmp", folder + "/" + name);
}
function say(fields: string[]): void { print(fields.map(escapeField).join("\t")); }
function state(text: string): void { put("state", text); say(["state", text]); }

function svg(text: string): string {
  const rows: boolean[][] = qrRows(text);
  const size: number = rows.length + 8;
  let path: string = "";
  for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows.length; x++) if (rows[y][x]) path = path + `M${x + 4} ${y + 4}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size * 8}" height="${size * 8}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${size}v${size}H0z"/><path d="${path}"/></svg>\n`;
}

async function deliver(wa: WhatsApp, name: string): Promise<void> {
  const path: string = folder + "/out/" + name;
  const text = readFileSync(path + ".req");
  rmSync(path + ".req");
  if (text.isOk() == false) return;
  const whole: string = text.value();
  const eol: number = whole.indexOf("\n");
  const sent = await wa.sendText(whole.substring(0, eol), whole.substring(eol + 1));
  put("out/" + name + ".res", sent.isOk() ? "ok " + sent.value() : "error " + sent.error());
}

// Lo que pide el plugin. Se mira a menudo: un directorio vacío no cuesta nada.
async function attend(wa: WhatsApp): Promise<void> {
  while (wa.isStopped() == false) {
    if (existsSync(folder + "/unlink")) {
      const done = await wa.logout();
      if (done.isOk()) { rmSync(folder + "/on"); state("off"); }
      else { state("error no se ha podido desvincular: " + done.error()); }
      rmSync(folder + "/unlink");
      if (done.isOk()) return;
    }
    if (linked() == false) { wa.stop(); state("off"); return; }
    if (wa.isReady()) {
      const names = readdirSync(folder + "/out");
      // De uno en uno, para que lleguen en orden.
      if (names.isOk()) for (const name of names.value().filter((one: string): boolean => one.endsWith(".req")).sort()) await deliver(wa, name.substring(0, name.length - 4));
    }
    await sleep(200);
  }
}

function told(event: WhatsAppEvent): void {
  const m: Message = event.message;
  if (event.kind == "qr") { put("qr.svg", svg(event.text)); put("state", "linking"); say(["qr", event.text]); return; }
  if (event.kind == "message") { if (m.kind != "deleted" && m.edited == false) say(["message", m.chat, m.name, m.fromMe ? "1" : "0", m.kind, m.text]); return; }
  if (event.kind == "receipt") return;
  if (event.kind == "paired" || event.kind == "connected") rmSync(folder + "/qr.svg");
  if (event.kind == "loggedout") rmSync(folder + "/on");
  state((event.kind + " " + event.text).trim());
}

mkdirSync(folder + "/out", { recursive: true });
spawnSync("chmod", ["700", folder]);
// Lo que quedó sin enviar de otra vez ya no lo espera nadie.
const old = readdirSync(folder + "/out");
if (old.isOk()) for (const name of old.value()) rmSync(folder + "/out/" + name);
rmSync(folder + "/unlink");

const opened = await WhatsApp.open({ folder: folder + "/account", name: "pro-agent", url: process.env["PRO_AGENT_WHATSAPP_URL"], root: process.env["PRO_AGENT_WHATSAPP_ROOT"] });
if (opened.isOk() == false) { state("error " + opened.error()); process.exit(1); }
const wa: WhatsApp = opened.value();
state("connecting");
spawn(attend(wa));
while (true) {
  const event: WhatsAppEvent = await wa.next();
  if (event.kind.length == 0) break;
  told(event);
}
rmSync(folder + "/qr.svg");
