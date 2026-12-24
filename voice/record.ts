// Graba hasta que se deja de hablar y lo transcribe. Se ejecuta en un proceso aparte
// (worker:voice-record), así que puede esperar. Va diciendo cómo va, una línea cada vez:
//   listening · level <0-8> · transcribing · text <lo dicho> · nothing <por qué> · error <por qué> · fallback <por qué>
// Transcribe el servicio elegido (cloud.ts) y, si no puede, Whisper con la misma grabación: no hay que repetir.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, statSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { Settings, voiceFolder, whisperPath, modelPath, recorder, hasProgram, chosenService, serviceProblem, whisperReady } from "./setup";
import { Service, cloudTranscribe } from "./cloud";

const rate: number = 16000;
const step: number = 0.1;              // cada cuánto se mira, en segundos
const silence: number = 1.4;           // callado este tiempo, ha terminado
const patience: number = 8;            // sin decir nada, se deja
const longest: number = 180;

// Bytes sueltos: el dialecto escribe en UTF-8 los códigos de más de 127, printf no.
function bytes(octal: string): string { return spawnSync("printf", ["%b", octal]).stdout; }
function little(value: number, size: number): string {
  let out: string = "";
  let left: number = value + 0;        // sin esto, un -0 se escribe "-0"
  for (let i = 0; i < size; i++) {
    const byte: number = left % 256;
    out = out + "\\0" + numberToString(Math.floor(byte / 64)) + numberToString(Math.floor(byte / 8) % 8) + numberToString(byte % 8);
    left = Math.floor(left / 256);
  }
  return out;
}

export function wavHeader(size: number): string {
  return bytes("RIFF" + little(36 + size, 4) + "WAVEfmt " + little(16, 4) + little(1, 2) + little(1, 2) + little(rate, 4) + little(rate * 2, 4) + little(2, 2) + little(16, 2) + "data" + little(size, 4));
}

// Un pitido corto, para saber sin mirar la pantalla que está escuchando o que ha terminado.
function beep(name: string, tone: number): void {
  const path: string = voiceFolder() + "/pitido-" + name + ".wav";
  if (existsSync(path) == false) {
    const samples: number = rate * 0.12;
    let data: string = "";
    for (let i = 0; i < samples; i++) {
      const fade: number = Math.min(1, Math.min(i, samples - i) / 200);
      // Una parábola por media onda: suena como un seno.
      const turn: number = (tone * i / rate) % 1;
      const half: number = turn < 0.5 ? turn * 2 : turn * 2 - 1;
      const value: number = Math.round((turn < 0.5 ? 1 : -1) * 4 * half * (1 - half) * 6000 * fade);
      data = data + little(value < 0 ? value + 65536 : value, 2);
    }
    writeFileSync(path, wavHeader(samples * 2) + bytes(data));
  }
  const player: string = hasProgram("paplay") ? "paplay" : hasProgram("pw-play") ? "pw-play" : "aplay -q";
  spawnSync("/bin/sh", ["-c", "timeout 2 " + player + " \"$1\" >/dev/null 2>&1", "sh", path]);
}

// Volumen medio (RMS) de un trozo de muestras de 16 bits.
export function loudness(data: constRef<string>, from: number, to: number): number {
  let sum: number = 0;
  let count: number = 0;
  for (let i = from; i + 1 < to; i = i + 2) {
    const raw: number = data.charCodeAt(i + 1) * 256 + data.charCodeAt(i);
    const value: number = raw > 32767 ? raw - 65536 : raw;
    sum = sum + value * value;
    count = count + 1;
  }
  return count == 0 ? 0 : Math.sqrt(sum / count);
}

function size(path: string): number {
  const found = statSync(path);
  return found.isOk() ? found.value().size : 0;
}

// Whisper rellena el silencio con cosas como "[Música]" o "(aplausos)".
export function spoken(output: string): string {
  let text: string = output.replaceAll("\n", " ").trim();
  while (text.includes("  ")) text = text.replaceAll("  ", " ");
  if ((text.startsWith("[") && text.endsWith("]")) || (text.startsWith("(") && text.endsWith(")")) || (text.startsWith("*") && text.endsWith("*"))) return "";
  return text;
}

// `stop` es un fichero: si aparece, se deja de grabar ya.
export function recordAndTranscribe(s: Settings, stop: string): void {
  const record: string = recorder(s);
  if (record.length == 0) { print("error no hay con qué grabar: instala pulseaudio-utils (parecord) o pipewire (pw-record)"); return; }
  const services: Service[] = chosenService(s);
  if (services.length == 0 && whisperReady(s) == false) { print("error falta Whisper: escribe /voice install"); return; }
  mkdirSync(voiceFolder(), { recursive: true });
  // Lo que quedó de dictados cancelados a medias.
  spawnSync("find", [voiceFolder(), "-maxdepth", "1", "-name", "grabando-*", "-mmin", "+10", "-exec", "rm", "-rf", "{}", "+"]);
  const made = spawnSync("mktemp", ["-d", voiceFolder() + "/grabando-XXXXXX"]);
  if (made.status != 0) { print("error no se puede escribir en " + voiceFolder()); return; }
  const folder: string = made.stdout.trim();
  if (listen(s, stop, folder, record, services.length > 0 ? services[0].longest : longest) == false) { rmSync(folder, { recursive: true }); return; }
  if (services.length == 0) transcribe(s, folder); else transcribeWith(services[0], s, folder);
  // El audio no se conserva.
  rmSync(folder, { recursive: true });
}

/** Solo graba, para mandárselo a un pro-agent de otro equipo (connect/main.ts): acaba con "file <carpeta>". */
export function recordOnly(s: Settings, stop: string, limit: number): void {
  const record: string = recorder(s);
  if (record.length == 0) { print("error no hay con qué grabar: instala pulseaudio-utils (parecord) o pipewire (pw-record)"); return; }
  mkdirSync(voiceFolder(), { recursive: true });
  const made = spawnSync("mktemp", ["-d", voiceFolder() + "/grabando-XXXXXX"]);
  if (made.status != 0) { print("error no se puede escribir en " + voiceFolder()); return; }
  const folder: string = made.stdout.trim();
  if (listen(s, stop, folder, record, limit)) print("file " + folder); else rmSync(folder, { recursive: true });
}

/** Transcribe un WAV que ha llegado de otro equipo, y lo borra. Dice lo mismo que recordAndTranscribe. */
export function transcribeFile(s: Settings, path: string): void {
  const services: Service[] = chosenService(s);
  mkdirSync(voiceFolder(), { recursive: true });
  const made = spawnSync("mktemp", ["-d", voiceFolder() + "/grabando-XXXXXX"]);
  if (made.status != 0) { rmSync(path); print("error no se puede escribir en " + voiceFolder()); return; }
  const folder: string = made.stdout.trim();
  if (spawnSync("mv", ["--", path, folder + "/dictado.wav"]).status != 0) print("error no se puede leer la grabación");
  else if (services.length == 0) transcribe(s, folder);
  else transcribeWith(services[0], s, folder);
  rmSync(folder, { recursive: true });
}

// Deja lo dicho en `folder`/dictado.wav. false si no hay nada que transcribir (y ya ha dicho por qué).
function listen(s: Settings, stop: string, folder: string, record: string, limit: number): boolean {
  const raw: string = folder + "/audio.wav";   // pw-record elige el formato por la extensión
  const errors: string = folder + "/errores";
  const pid: string = spawnSync("/bin/sh", ["-c", "exec " + record + " >/dev/null 2>\"$2\" </dev/null & echo $!", "sh", raw, errors]).stdout.trim();
  const end = (): void => { spawnSync("/bin/sh", ["-c", "kill $1 2>/dev/null; sleep 0.2", "sh", pid]); };

  // Con cascos Bluetooth, cambiar al modo con micrófono tarda; hasta entonces no hay audio.
  let waited: number = 0;
  while (size(raw) < 1000 && waited < 5 && existsSync(stop) == false) { spawnSync("sleep", ["0.1"]); waited = waited + 0.1; }
  if (size(raw) < 1000) {
    end();
    const why = readFileSync(errors);
    print("error no llega audio del micrófono" + (why.isOk() && why.value().trim().length > 0 ? ": " + why.value().trim().replaceAll("\n", " ") : ""));
    return false;
  }
  if (s.beep) beep("inicio", 880);
  print("listening");

  let from: number = size(raw);
  from = from - from % 2;
  const start: number = from;
  let quiet: number = 1000000;         // el ruido de fondo: lo más bajo que se ha oído
  let spoke: boolean = false;
  let still: number = 0;
  let elapsed: number = 0;
  let shown: number = -1;
  while (elapsed < limit && existsSync(stop) == false) {
    spawnSync("sleep", [numberToString(step)]);
    const now: number = size(raw);
    if (now - from < 1600) { if (now == from) elapsed = elapsed + step; continue; }
    const data = readFileSync(raw);
    if (data.isOk() == false) break;
    const to: number = data.value().length - data.value().length % 2;
    const volume: number = loudness(data.value(), from, to);
    const seconds: number = (to - from) / (rate * 2);
    from = to;
    elapsed = elapsed + seconds;
    quiet = Math.min(quiet, Math.max(volume, 20));
    const voice: boolean = volume > Math.max(250, Math.min(quiet, 1000) * 3);
    if (voice) { spoke = true; still = 0; } else still = still + seconds;
    let level: number = 0;             // cada escalón, el doble de volumen
    for (let top = 90; top < volume && level < 8; top = top * 2) level = level + 1;
    if (level != shown) { print("level " + numberToString(level)); shown = level; }
    if (spoke && still >= silence) break;
    if (spoke == false && elapsed >= patience) break;
  }
  end();
  if (s.beep) beep("fin", 587);
  if (spoke == false) { print("nothing no te he oído"); return false; }

  print("transcribing");
  const data = readFileSync(raw);
  if (data.isOk() == false) { print("error no se puede leer la grabación"); return false; }
  const audio: string = data.value().substring(start, data.value().length - data.value().length % 2);
  const wav: string = folder + "/dictado.wav";
  if (writeFileSync(wav, wavHeader(audio.length) + audio).isOk() == false) { print("error no se puede guardar la grabación"); return false; }
  return true;
}

function told(output: string): void {
  const text: string = spoken(output);
  print(text.length > 0 ? "text " + text : "nothing no se ha entendido nada");
}

function transcribeWith(service: Service, s: Settings, folder: string): void {
  const lacks: string = serviceProblem(service);
  const heard = lacks.length > 0 ? err<string>(lacks) : cloudTranscribe(service, folder, s.language, s.hint);
  if (heard.isOk()) { told(heard.value()); return; }
  const why: string = service.label + ": " + heard.error();
  if (whisperReady(s) == false) { print("error " + why + ". Whisper lo haría en su lugar, pero falta: /voice install"); return; }
  print("fallback " + why);
  transcribe(s, folder);
}

function transcribe(s: Settings, folder: string): void {
  const threads: string = spawnSync("nproc", []).stdout.trim();
  const done = spawnSync(whisperPath(s), ["-m", modelPath(s), "-f", folder + "/dictado.wav", "-l", s.language, "--no-timestamps", "--no-prints", "--threads", threads.length > 0 ? threads : "4", "--prompt", s.hint]);
  if (done.status != 0) { print("error whisper falló: " + done.stderr.trim().replaceAll("\n", " ")); return; }
  told(done.stdout);
}
