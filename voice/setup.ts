// Lo que hace falta para transcribir: grabadora, whisper.cpp, un modelo y, para el botón
// de los cascos, permiso para leerlo.
import process from "estatic:process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { option, shellQuote } from "../common";

export class Settings {
  model: string; whisper: string; language: string; hint: string; source: string; device: string;
  button: boolean; beep: boolean; send: string;
  constructor() { this.model = "large-v3-turbo-q5_0"; this.whisper = ""; this.language = "es"; this.hint = ""; this.source = ""; this.device = "(AVRCP)"; this.button = true; this.beep = true; this.send = "button"; }
}

export function readSettings(options: string): Settings {
  const s: Settings = new Settings();
  s.model = option(options, "voice_model", s.model);
  s.whisper = option(options, "voice_whisper", "");
  s.language = option(options, "voice_language", s.language);
  s.hint = option(options, "voice_hint", "Conversación técnica de programación.");
  s.source = option(options, "voice_source", "");
  s.device = option(options, "voice_button", s.device);
  s.button = s.device != "off";
  s.beep = option(options, "voice_beep", "on") != "off";
  s.send = option(options, "voice_send", s.send);
  return s;
}

export function voiceFolder(): string { return (process.env["HOME"] ?? "") + "/.pro-agent/voice"; }

// Quién transcribe: con /voice-deep encendido, ese plugin; si no, Whisper aquí mismo.
function choiceFile(): string { return voiceFolder() + "/voice-deep"; }
export function deepChosen(): boolean { return existsSync(choiceFile()); }
export function chooseDeep(on: boolean): boolean {
  mkdirSync(voiceFolder(), { recursive: true });
  if (on) return writeFileSync(choiceFile(), "").isOk();
  rmSync(choiceFile());
  return deepChosen() == false;
}

export function hasProgram(name: string): boolean { return spawnSync("/bin/sh", ["-c", "command -v \"$1\" >/dev/null 2>&1", "sh", name]).status == 0; }

// "" si no está.
export function whisperPath(s: Settings): string {
  if (s.whisper.length > 0) return existsSync(s.whisper) ? s.whisper : "";
  const own: string = voiceFolder() + "/whisper.cpp/build/bin/whisper-cli";
  if (existsSync(own)) return own;
  return hasProgram("whisper-cli") ? "whisper-cli" : "";
}

export function modelPath(s: Settings): string {
  const path: string = s.model.startsWith("/") ? s.model : voiceFolder() + "/ggml-" + s.model + ".bin";
  return existsSync(path) ? path : "";
}

// Cómo grabar 16 kHz mono de 16 bits en el fichero "$1". pw-record escribe un WAV.
export function recorder(s: Settings): string {
  const from = (flag: string): string => s.source.length > 0 ? " " + flag + shellQuote(s.source) : "";
  if (hasProgram("parecord")) return "parecord --raw --format=s16le --rate=16000 --channels=1 --latency-msec=100" + from("--device=") + " \"$1\"";
  if (hasProgram("pw-record")) return "pw-record --rate 16000 --channels 1 --format s16" + from("--target ") + " \"$1\"";
  if (hasProgram("arecord")) return "arecord -q -t raw -f S16_LE -r 16000 -c 1" + from("-D ") + " \"$1\"";
  return "";
}

const version: string = "v1.9.6";
const commit: string = "96ec4d9823e9d0211944172da35f9f29134af990";
// De https://huggingface.co/ggerganov/whisper.cpp
const models: string[] = ["large-v3-turbo-q5_0", "small-q5_1"];
const hashes: string[] = ["e050f7970618a659205450ad97eb95a18d69c9ee", "6fe57ddcfdd1c6b07cdcc73aaf620810ce5fc771"];
const sizes: number[] = [547, 181];   // en MB

export function knownModel(name: string): boolean { return models.includes(name); }

// Compila whisper.cpp si no está y descarga el modelo, comprobando los dos. Va diciendo
// cómo va por el descriptor 3 (ver tui/task.ts).
export function installScript(s: Settings, model: string): string {
  const folder: string = shellQuote(voiceFolder());
  const file: string = "ggml-" + model + ".bin";
  const total: string = numberToString(sizes[models.indexOf(model)]);
  const build: string = whisperPath(s).length > 0 ? "" : "for p in git cmake c++; do command -v $p >/dev/null || { echo \"falta $p\"; exit 1; }; done\n"
    + "echo '- descargando Whisper' >&3\n"
    + "rm -rf whisper.cpp\ngit -c advice.detachedHead=false clone -q --depth 1 -b " + version + " https://github.com/ggml-org/whisper.cpp whisper.cpp\n"
    + "[ \"$(git -C whisper.cpp rev-parse HEAD)\" = " + commit + " ] || { echo 'whisper.cpp no es la versión esperada'; exit 1; }\n"
    + ": >compilar.log\n"
    // cmake escribe "[ 45%] Building…"
    + "compilando() { p=$(sed -n 's/^\\[ *\\([0-9]*\\)%\\].*/\\1/p' compilar.log | tail -n 1); echo \"${p:--} compilando Whisper\"; }\n"
    + "{ cmake -S whisper.cpp -B whisper.cpp/build -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=OFF -DWHISPER_BUILD_TESTS=OFF && cmake --build whisper.cpp/build --target whisper-cli -j; } >>compilar.log 2>&1 &\n"
    + "seguir $! compilando || { tail -n 5 compilar.log; exit 1; }\n";
  return "set -e\nmkdir -p " + folder + "\ncd " + folder + "\n"
    // seguir <pid> <función>: espera al proceso y, mientras, enseña lo que diga la función.
    + "seguir() { while kill -0 \"$1\" 2>/dev/null; do \"$2\" >&3; sleep 1; done; wait \"$1\"; }\n"
    + build
    + "[ -f " + file + " ] && exit 0\n"
    + ": >" + file + ".parte\n"
    + "bajando() { n=$(($(wc -c <" + file + ".parte) / 1048576)); echo \"$((n * 100 / " + total + ")) descargando el modelo ($n de " + total + " MB)\"; }\n"
    + "curl -fsSL --retry 3 -o " + file + ".parte https://huggingface.co/ggerganov/whisper.cpp/resolve/main/" + file + " &\n"
    + "seguir $! bajando || { rm -f " + file + ".parte; echo 'no se ha podido descargar el modelo'; exit 1; }\n"
    + "echo '- comprobando el modelo' >&3\n"
    + "echo '" + hashes[models.indexOf(model)] + "  " + file + ".parte' | sha1sum -c --quiet || { rm -f " + file + ".parte; echo 'el modelo no se descargó bien'; exit 1; }\n"
    + "mv " + file + ".parte " + file + "\n";
}

// El dispositivo del botón: "/dev/input/event21" y su nombre, o "" si no está conectado.
// BlueZ lo llama "<cascos> (AVRCP)".
export function findButton(s: Settings): string[] {
  const none: string[] = ["", ""];
  if (s.device.startsWith("/")) return existsSync(s.device) ? [s.device, s.device] : none;
  const listed = readFileSync("/proc/bus/input/devices");
  if (listed.isOk() == false) return none;
  for (const block of listed.value().split("\n\n")) {
    let name: string = "";
    let event: string = "";
    for (const text of block.split("\n")) {
      if (text.startsWith("N: Name=")) name = text.substring(8).replaceAll("\"", "");
      if (text.startsWith("H: Handlers=")) { for (const word of text.substring(12).split(" ")) { if (word.startsWith("event")) event = word; } }
    }
    if (name.includes(s.device) && event.length > 0) return ["/dev/input/" + event, name];
  }
  return none;
}

export const buttonRule: string = "echo 'KERNEL==\"event*\", SUBSYSTEM==\"input\", ATTRS{name}==\"*(AVRCP)\", TAG+=\"uaccess\"' | sudo tee /etc/udev/rules.d/70-pro-agent-cascos.rules\nsudo udevadm control --reload && sudo udevadm trigger --subsystem-match=input";

export function canRead(path: string): boolean { return spawnSync("test", ["-r", path]).status == 0; }
