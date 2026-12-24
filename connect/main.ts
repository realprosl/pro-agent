// La pantalla de un pro-agent que corre en otro equipo (--serve), en este terminal. Aquí no hay agente
// ni plugins: solo se enseña y se teclea. Es un programa aparte, build/pro-agent-connect, que se puede
// copiar solo a otro equipo; "pro-agent --connect" lo lanza.
//
//   pro-agent-connect https://mi.servidor
import { argument, argumentCount, exitProcess } from "estatic:process";
import process from "estatic:process";
import child_process, { spawnSync } from "estatic:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "estatic:fs";
import terminal from "estatic:terminal";
import { attach, sendAudio, useRecorder } from "easy-ui/remote";
import { askKey, remoteAddress, saveKey, savedKey } from "../web/access";
import { readSettings, voiceFolder } from "../voice/setup";
import { recordOnly } from "../voice/record";

let address: string = "";
let key: string = "";

// La clave que ha valido se guarda para la próxima.
function opened(): void {
  if (savedKey(address) != key) saveKey(address, key);
}

async function run(): Promise<void> {
  const problem: string = await attach(address, key, opened);
  printError("pro-agent: " + address + ": " + problem);
  if (problem.includes("clave") && savedKey(address) == key) {
    saveKey(address, "");
    printError("Se ha olvidado la clave guardada: vuelve a conectar para escribir otra.");
  }
  exitProcess(1);
}

function connectTo(text: string): void {
  const wanted = remoteAddress(text);
  if (wanted.isOk() == false) { printError("pro-agent: " + wanted.error()); exitProcess(2); return; }
  address = wanted.value();
  key = savedKey(address);
  if (key.length == 0) key = askKey(address);
  if (key.length == 0) { printError("pro-agent: falta la clave (en el servidor: pro-agent --server-key)"); exitProcess(2); return; }
  run();
}

// --- Dictar ---
// Si el servidor lo pide, graba el micrófono de este equipo (voice/record.ts, en otro proceso: espera) y se lo manda.
// "pro-agent-connect --record <fichero para parar>" es ese proceso.

// Lo que cabe en un mensaje de easy-ui (4 MB).
const longest: number = 115;
let program: string = "";
let recorders: ChildProcess[] = [];
let wanted: boolean = false;        // lo que se graba aún interesa
let line: string = "";
function stopFile(): string { return voiceFolder() + "/parar-" + numberToString(process.pid); }

function told(text: string): void {
  const space: number = text.indexOf(" ");
  const what: string = space < 0 ? text : text.substring(0, space);
  const rest: string = space < 0 ? "" : text.substring(space + 1);
  if (what == "file") {
    const data = readFileSync(rest + "/dictado.wav");
    if (wanted) { if (data.isOk()) sendAudio("done", data.value()); else sendAudio("error", "no se puede leer la grabación"); }
    rmSync(rest, { recursive: true });
    wanted = false;
  } else if (wanted && (what == "listening" || what == "level")) sendAudio(what, rest);
  else if (wanted && (what == "nothing" || what == "error")) { sendAudio("error", rest); wanted = false; }
}

function dictate(action: string): void {
  if (action != "start") { if (action == "cancel") wanted = false; if (recorders.length > 0) writeFileSync(stopFile(), ""); return; }
  if (recorders.length > 0) { sendAudio("error", "aún se está cerrando la grabación anterior"); return; }
  mkdirSync(voiceFolder(), { recursive: true });
  rmSync(stopFile());
  wanted = true;
  line = "";
  const child: ChildProcess = child_process.spawn(program, ["--record", stopFile()]);
  recorders = [child];
  child.stdout.on("data", (chunk: string) => {
    const lines: string[] = (line + chunk).split("\n");
    line = lines[lines.length - 1];
    for (const text of lines.slice(0, -1)) told(text);
  });
  child.on("close", (code: number) => {
    recorders = [];
    rmSync(stopFile());
    if (wanted) { wanted = false; sendAudio("error", "se cortó la grabación"); }
  });
}

if (argumentCount() == 3 && argument(1) == "--record") { recordOnly(readSettings(""), argument(2), longest); exitProcess(0); }
if (argumentCount() != 2 || argument(1).startsWith("-")) { print("uso: pro-agent-connect https://mi.servidor"); exitProcess(2); }
if (terminal.isTTY() == false) { printError("pro-agent: --connect necesita un terminal"); exitProcess(2); }
program = spawnSync("/bin/sh", ["-c", "readlink /proc/$PPID/exe 2>/dev/null || realpath \"$(command -v \"$1\")\"", "sh", argument(0)]).stdout.trim();
useRecorder(dictate);
connectTo(argument(1));
