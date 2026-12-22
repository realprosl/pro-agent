// Dictado: graba el micrófono, lo transcribe en el equipo con whisper.cpp y lo escribe o
// lo envía. Se empieza con ctrl+r o con el botón de play/pausa de unos cascos Bluetooth, y
// termina solo al dejar de hablar (o repitiendo). Linux.
// Con /voice-deep encendido, la grabación se le pasa a ese plugin para que la transcriba.
//
//   boot:voice          empieza a vigilar el botón
//   key:ctrl+r, key:escape
//   worker:voice-record graba y transcribe, en otro proceso (voice/record.ts)
//   event:voice-record, event:voice-button   lo que van diciendo los procesos
//   command:voice       /voice: cómo está todo, e instalar lo que falte
import { mkdirSync, writeFileSync, rmSync, existsSync } from "estatic:fs";
import process from "estatic:process";
import { record, parseTranscript } from "../common";
import { line } from "../views";
import { Settings, readSettings, voiceFolder, hasProgram, whisperPath, modelPath, recorder, knownModel, installScript, findButton, buttonRule, canRead, deepChosen } from "../voice/setup";
import { recordAndTranscribe } from "../voice/record";
import { buttonScript } from "../voice/button";

let settings: Settings = new Settings();
let recording: boolean = false;
let fromButton: boolean = false;
let lastPress: number = 0;
let watching: string = "";       // el dispositivo que se está leyendo

@dlexport("plugin_info") function info(): string { return "voice\nboot:voice,key:ctrl+r,key:escape,worker:voice-record,event:voice-record,event:voice-button,command:voice,start:voice\ncommand:voice: dictado por voz"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  settings = readSettings(options);
  return ok("");
}

function stopFile(): string { return voiceFolder() + "/parar-" + numberToString(process.pid); }

// Empieza o, si ya está grabando, termina.
function toggle(button: boolean): string {
  if (recording) { writeFileSync(stopFile(), ""); return ""; }
  if (recorder(settings).length == 0 || (deepChosen() == false && (whisperPath(settings).length == 0 || modelPath(settings).length == 0))) return record("notice", "para dictar falta algo: mira /voice");
  mkdirSync(voiceFolder(), { recursive: true });
  rmSync(stopFile());
  recording = true;
  fromButton = button;
  return record("status", "preparando el micrófono…") + record("start", "voice-record\n" + stopFile());
}

const bars: string = "▁▂▃▄▅▆▇█";   // 3 bytes cada una
function listening(level: number): string {
  const at: number = Math.max(0, Math.min(7, level - 1)) * 3;
  return record("status", "escuchando " + bars.substring(at, at + 3) + " · " + "termina solo al callar · esc cancela");
}

function ended(actions: string): string {
  recording = false;
  rmSync(stopFile());
  return actions + record("status", "");
}

// Lo dictado: ¿se envía o solo se escribe?
function delivery(): string { return settings.send == "always" || (settings.send == "button" && fromButton) ? "send" : "insert"; }

function heard(text: string): string {
  const space: number = text.indexOf(" ");
  const what: string = space < 0 ? text : text.substring(0, space);
  const rest: string = space < 0 ? "" : text.substring(space + 1);
  if (what == "listening") return listening(1);
  if (what == "level") return listening(rest.charCodeAt(0) - 48);
  if (what == "transcribing") return record("status", "transcribiendo…");
  if (what == "text") return ended(record(delivery(), rest));
  if (what == "recorded") return ended("") + record("status", "transcribiendo…") + record("start", "voice-deep\n" + delivery() + "\n" + rest);
  if (what == "nothing") return ended(record("notice", rest));
  if (what == "error") return ended(record("error", "dictado: " + rest));
  return "";
}

// Los cascos van y vienen: se mira cada poco (event:voice-button llega también al acabar
// el proceso anterior) y se lee el botón cuando aparecen.
function watchButton(): string {
  if (settings.button == false || hasProgram("flock") == false) return "";
  const found: string[] = findButton(settings);
  const ready: boolean = found[0].length > 0 && canRead(found[0]);
  const before: string = watching;
  watching = ready ? found[0] : "";
  const news: string = ready && before != found[0] ? record("notice", "botón de los cascos listo: " + found[1]) : "";
  return news + record("run", "voice-button\n" + (ready ? buttonScript(found[0]) + "\nsleep 1" : "sleep 3"));
}

function button(event: string): string {
  if (event.startsWith("exit")) return watchButton();
  if (event != "line\npress") return "";
  // Hay cascos que mandan play y pausa seguidos en cada pulsación.
  const now: number = Date.now();
  if (now - lastPress < 600) return "";
  lastPress = now;
  return toggle(true);
}

function state(): string {
  const device: string[] = findButton(settings);
  const tool: string = recorder(settings);
  const whisper: string = whisperPath(settings);
  const model: string = modelPath(settings);
  const deep: boolean = deepChosen();
  const missing: string = deep ? "  · sin " : "  ✗ ";
  const out: string[] = [
    "Dictado: ctrl+r, o el botón de play/pausa de los cascos",
    (deep ? "  ✓ transcribe DeepSeek (/voice-deep off vuelve a Whisper)" : "  ✓ transcribe Whisper en tu equipo (/voice-deep usa DeepSeek, más rápido)"),
    (tool.length > 0 ? "  ✓ grabadora: " + tool.split(" ")[0] : "  ✗ grabadora: instala pulseaudio-utils o pipewire"),
    (whisper.length > 0 ? "  ✓ whisper: " + whisper : missing + "whisper: /voice install"),
    (model.length > 0 ? "  ✓ modelo: " + settings.model : missing + "modelo " + settings.model + ": /voice install")
  ];
  if (settings.button == false) out.push("  · botón: desactivado (voice_button off)");
  else if (device[0].length == 0) out.push("  ✗ botón: no veo unos cascos Bluetooth conectados");
  else if (canRead(device[0]) == false) { out.push("  ✗ botón: sin permiso para leer el de " + device[1] + ". Una sola vez, en otra terminal:"); out.push(buttonRule); }
  else out.push("  ✓ botón: " + device[1] + (hasProgram("evtest") ? "" : " (instala evtest para que la música no responda también)"));
  return out.join("\n");
}

function command(payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const values: string[] = parsed.value().contents;
  const text: string = values[0].trim();
  if (text.length == 0) return ok("done\n" + state());
  if (text == "install" || text.startsWith("install ")) {
    const model: string = text.length > 8 ? text.substring(8).trim() : settings.model;
    if (knownModel(model) == false) return err<string>("modelos: large-v3-turbo-q5_0 (547 MB, el mejor) o small-q5_1 (181 MB, más rápido)");
    if (values.length == 1) return ok("exec\n3600\n" + installScript(settings, model));
    if (values[1].startsWith("0\n") == false) return err<string>("no se ha podido instalar\n" + values[1].substring(values[1].indexOf("\n") + 1).trim());
    settings.model = model;
    return ok("done\n" + state());
  }
  return err<string>("uso: /voice · /voice install [large-v3-turbo-q5_0 | small-q5_1]");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "boot:voice") return ok(watchButton());
  if (service == "key:ctrl+r") return ok(toggle(false));
  if (service == "key:escape") return ok(recording ? record("stop", "voice-record") + ended(record("notice", "dictado cancelado")) : "");
  if (service == "event:voice-button") return ok(button(payload));
  if (service == "event:voice-record") {
    if (payload.startsWith("line\n")) return ok(recording ? heard(payload.substring(5)) : "");
    return ok(recording ? ended(record("error", "dictado: se cortó " + payload.substring(5).trim())) : "");
  }
  if (service == "worker:voice-record") { recordAndTranscribe(settings, payload); return ok(""); }
  if (service == "command:voice") return command(payload);
  if (service == "start:voice") return ok(deepChosen() || (whisperPath(settings).length > 0 && modelPath(settings).length > 0) ? "voz: ctrl+r o el botón de los cascos" : "voz: sin instalar (/voice install, o /voice-deep)");
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  return ok(payload.split("\n").map((text: string): string => text.startsWith("  ") ? line(text.startsWith("  ✗") ? "plain" : "dim", text.trim()) : line(text.includes("sudo") ? "command" : "title", text)).join(""));
}
