// Lo que hace falta para transcribir: grabadora, whisper.cpp, un modelo y, para el botón
// de los cascos, permiso para leerlo. Y quién transcribe.
import process from "estatic:process";
import { existsSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { option, shellQuote } from "../common";
import { keyValue } from "../keys";
import { Service, serviceNames, servicesNamed } from "./cloud";

export class Settings {
  model: string; whisper: string; language: string; hint: string; source: string; device: string;
  button: boolean; beep: boolean; send: string;
  use: string;             // quién transcribe: "whisper" o "<servicio> [modelo]"
  options: string;         // la configuración, para lo que se cambie de cada servicio
  constructor() { this.model = "large-v3-turbo-q5_0"; this.whisper = ""; this.language = "es"; this.hint = ""; this.source = ""; this.device = "(AVRCP)"; this.button = true; this.beep = true; this.send = "button"; this.use = "whisper"; this.options = ""; }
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
  s.options = options;
  return s;
}

export function voiceFolder(): string { return (process.env["HOME"] ?? "") + "/.pro-agent/voice"; }

function wordsOf(text: string): string[] { return text.split(" ").filter((word: string): boolean => word.length > 0); }

/** Por qué no vale lo que sigue a «voice» en la configuración o a /voice, o "". */
export function useProblem(text: string): string {
  const words: string[] = wordsOf(text);
  if (words.length == 0 || words.length > 2 || (words[0] != "whisper" && servicesNamed(words[0]).length == 0)) return "no sé transcribir con «" + text + "». Vale: whisper, " + serviceNames().join(", ") + ", y detrás, si quieres, el modelo";
  if (words.length == 2 && words[0] == "deepseek") return "la voz de deepseek no tiene modelos para elegir";
  return "";
}

/** Cambia quién transcribe. Con Whisper, el modelo es el de su equipo. */
export function chooseUse(s: ref<Settings>, text: string): void {
  const words: string[] = wordsOf(text);
  s.use = words.join(" ");
  if (words[0] == "whisper" && words.length == 2) s.model = words[1];
}

function isUse(row: string): boolean { return (row.replaceAll("\t", " ").trim() + " ").startsWith("voice "); }

/** Lo que dice ahora la línea «voice» del fichero: con el agente en marcha, las opciones son las de cuando se abrió. */
export function savedUse(options: string): string {
  const read = readFileSync(option(options, "config_file", ""));
  if (read.isOk() == false) return option(options, "voice", "whisper");
  for (const row of read.value().split("\n")) { if (isUse(row)) return row.split("#")[0].replaceAll("\t", " ").trim().substring(5).trim(); }
  return "whisper";
}

/** Lo deja puesto en la línea «voice» de la configuración (el tui.conf), sin tocar nada más. */
export function saveUse(s: constRef<Settings>): boolean {
  const path: string = option(s.options, "config_file", "");
  const read = readFileSync(path);
  if (read.isOk() == false) return false;
  const rows: string[] = read.value().split("\n");
  const at: number = rows.findIndex((row: string): boolean => isUse(row));
  const fresh: string = "voice " + s.use;
  if (at < 0) return writeFileSync(path, read.value() + (read.value().endsWith("\n") ? "" : "\n") + fresh + "\n").isOk();
  const note: number = rows[at].indexOf("#");
  rows[at] = fresh + (note < 0 ? "" : "   " + rows[at].substring(note));
  return writeFileSync(path, rows.join("\n")).isOk();
}

/** El servicio elegido; ninguno si transcribe Whisper. */
export function chosenService(s: constRef<Settings>): Service[] {
  const words: string[] = wordsOf(s.use);
  const options: string = "" + s.options;
  const model: string = words.length > 1 ? words[1] : "";
  return servicesNamed(words[0]).map((one: Service): Service => {
    return { name: one.name, label: one.label, kind: one.kind, url: option(options, "voice_" + one.name + "_url", one.url), key: option(options, "voice_" + one.name + "_key_env", one.key), model: model.length > 0 ? model : one.model, fields: one.fields, longest: one.longest };
  });
}

/** Qué le falta a un servicio, o "". */
export function serviceProblem(one: constRef<Service>): string {
  if (keyValue(one.key).length == 0) return "falta la clave " + one.key;
  return hasProgram("curl") ? "" : "falta curl";
}

export function whisperReady(s: Settings): boolean { return whisperPath(s).length > 0 && modelPath(s).length > 0; }

export function hasProgram(name: string): boolean { return spawnSync("/bin/sh", ["-c", "command -v \"$1\" >/dev/null 2>&1", "sh", name]).status == 0; }

// "" si no está.
export function whisperPath(s: Settings): string {
  if (s.whisper.length > 0) return existsSync(s.whisper) ? s.whisper : "";
  const own: string = voiceFolder() + "/whisper.cpp/build/bin/whisper-cli";
  if (existsSync(own)) return own;
  // El del paquete ya compilado (compilar-whisper.sh), junto a pro-agent.
  const program = spawnSync("/bin/sh", ["-c", "dirname \"$(readlink /proc/$PPID/exe)\""]);
  const packed: string = program.stdout.trim() + "/whisper/whisper-cli";
  if (existsSync(packed)) return packed;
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

export function whisperModels(): string[] { return models.map((name: string, i: number): string => name + "\n" + numberToString(sizes[i]) + " MB" + (i == 0 ? ", el mejor" : ", más rápido")); }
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
