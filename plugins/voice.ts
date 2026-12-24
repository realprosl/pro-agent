// La voz: graba el micrófono, lo transcribe y lo escribe o lo envía. Transcribe quien diga la línea
// «voice» de la configuración: whisper (en el equipo) o un servicio (voice/cloud.ts), sea cual sea el
// modelo con el que se habla. Si el servicio falla, lo hace Whisper. Se empieza con ctrl+r o con el botón de play/pausa de unos cascos Bluetooth, y
// termina solo al dejar de hablar (o repitiendo). Linux.
//
//   boot:voice          empieza a vigilar el botón
//   key:ctrl+r, key:escape
//   worker:voice-record graba y transcribe, en otro proceso (voice/record.ts)
//   input:audio         el botón del micrófono, y lo que graba la pantalla de otro equipo (tui/listen.ts)
//   worker:voice-file   lo transcribe
//   event:voice-record, event:voice-file, event:voice-button   lo que van diciendo los procesos
//   worker:voice-install  escribe la orden que prepara Whisper (la usa install.sh)
//   secrets:voice       las variables con claves, que bash no debe ver
//   command:voice       /voice: cómo está todo; use cambia quién transcribe y lo guarda en la configuración; install, Whisper
//   complete:voice      lo que se puede poner detrás de /voice
import { mkdirSync, writeFileSync, rmSync, existsSync } from "estatic:fs";
import process from "estatic:process";
import { option, record, parseTranscript } from "../common";
import { line } from "../views";
import { keyValue } from "../keys";
import { Settings, readSettings, voiceFolder, hasProgram, whisperPath, modelPath, recorder, knownModel, installScript, findButton, buttonRule, canRead, useProblem, chooseUse, savedUse, saveUse, whisperModels, chosenService, serviceProblem, whisperReady } from "../voice/setup";
import { Service, serviceNames, servicesNamed } from "../voice/cloud";
import { recordAndTranscribe, transcribeFile } from "../voice/record";
import { buttonScript } from "../voice/button";

let settings: Settings = new Settings();
let recording: boolean = false;
let fromButton: boolean = false;
let away: boolean = false;        // graba otro equipo: el de la pantalla desde la que se ha pedido
let lastPress: number = 0;
let watching: string = "";       // el dispositivo que se está leyendo

@dlexport("plugin_info") function info(): string { return "voice\nboot:voice,key:ctrl+r,key:escape,worker:voice-record,worker:voice-install,worker:voice-file,event:voice-file,input:audio,secrets:voice,complete:voice,event:voice-record,event:voice-button,command:voice,start:voice\ncommand:voice: dictado por voz"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  let fresh: Settings = readSettings(options);
  const use: string = savedUse(options);
  const problem: string = useProblem(use);
  if (problem.length > 0) return err<string>("voice " + use + ": " + problem);
  chooseUse(fresh, use);
  settings = fresh;
  return ok("");
}

function stopFile(): string { return voiceFolder() + "/parar-" + numberToString(process.pid); }

function serviceReady(): boolean { return chosenService(settings).some((one: Service): boolean => serviceProblem(one).length == 0); }
function ready(): boolean { return serviceReady() || whisperReady(settings); }

// Lo mismo, pero graba la pantalla de otro equipo.
function toggleThere(): string {
  if (ready() == false) return record("notice", "para dictar falta algo: mira /voice");
  recording = true;
  fromButton = false;
  away = true;
  return record("status", "pidiendo el micrófono de tu equipo…") + record("listen", "start");
}

function audio(payload: string): string {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return "";
  const kinds: string[] = parsed.value().roles;
  if (kinds.includes("press")) return toggle(false, kinds.includes("remote"));
  if (kinds.includes("event") == false) return "";
  const parts: string[] = parsed.value().contents[kinds.indexOf("event")].split("\n");
  const path: string = parts[2];
  if (recording == false || away == false) { if (path.length > 0) rmSync(path); return ""; }
  if (parts[0] == "listening") return listening(1);
  if (parts[0] == "level") return listening(parts[1].charCodeAt(0) - 48);
  if (parts[0] == "error") return ended(record("notice", parts[1]));
  return record("status", "transcribiendo…") + record("start", "voice-file\n" + path + "\n" + settings.use + "\n" + settings.model);
}

function chosenBy(payload: string): string {
  const parts: string[] = payload.split("\n");
  chooseUse(settings, parts[1]);
  settings.model = parts[2];
  return parts[0];
}

// Empieza o, si ya está grabando, termina. `there`: la pantalla que lo pide es de otro equipo.
function toggle(button: boolean, there: boolean): string {
  if (recording && away) return record("listen", "stop");
  if (recording == false && there) return toggleThere();
  if (recording) { writeFileSync(stopFile(), ""); return ""; }
  if (recorder(settings).length == 0 || ready() == false) return record("notice", "para dictar falta algo: mira /voice");
  mkdirSync(voiceFolder(), { recursive: true });
  rmSync(stopFile());
  recording = true;
  away = false;
  fromButton = button;
  return record("status", "preparando el micrófono…") + record("start", "voice-record\n" + stopFile() + "\n" + settings.use + "\n" + settings.model);
}

// En el otro proceso, que solo ha leído la configuración: "<parar>\n<quién transcribe>\n<modelo de Whisper>".
function dictate(payload: string): void {
  recordAndTranscribe(settings, chosenBy(payload));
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
  if (what == "fallback") return record("notice", rest + ". Lo transcribe Whisper") + record("status", "transcribiendo con Whisper…");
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
  return toggle(true, false);
}

function state(): string {
  const device: string[] = findButton(settings);
  const tool: string = recorder(settings);
  const whisper: string = whisperPath(settings);
  const model: string = modelPath(settings);
  const out: string[] = [
    "Dictado: ctrl+r, o el botón de play/pausa de los cascos",
    ...chosenService(settings).map((one: Service): string => {
      const lacks: string = serviceProblem(one);
      const name: string = one.label + (one.model.length > 0 ? " (" + one.model + ")" : "");
      return lacks.length == 0 ? "  ✓ transcribe " + name + ": el audio se le envía; si falla, Whisper" : "  ✗ " + name + ": " + lacks + (lacks.includes("clave") ? " (expórtala o /models key " + one.name + ")" : "") + "; mientras, Whisper";
    }),
    ...(chosenService(settings).length == 0 ? ["  ✓ transcribe Whisper, en tu equipo"] : []),
    (tool.length > 0 ? "  ✓ grabadora: " + tool.split(" ")[0] : "  ✗ grabadora: instala pulseaudio-utils o pipewire"),
    (whisper.length > 0 ? "  ✓ whisper: " + whisper : "  ✗ whisper: /voice install"),
    (model.length > 0 ? "  ✓ modelo: " + settings.model : "  ✗ modelo " + settings.model + ": /voice install")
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
  if (text.startsWith("use ")) {
    const wanted: string = text.substring(4).trim();
    const problem: string = useProblem(wanted);
    if (problem.length > 0) return err<string>(problem);
    chooseUse(settings, wanted);
    if (saveUse(settings) == false) return err<string>("transcribe " + settings.use + ", pero solo hasta cerrar: no se puede escribir en " + option(settings.options, "config_file", "tui.conf"));
    return ok("done\n" + state() + "\n  Guardado en " + option(settings.options, "config_file", "") + ": voice " + settings.use);
  }
  return err<string>("uso: /voice · /voice use whisper|" + serviceNames().join("|") + " [modelo] · /voice install [large-v3-turbo-q5_0 | small-q5_1]");
}

// Se llama con cada letra: sin lanzar procesos.
function completed(typed: string): string {
  if (typed.startsWith("/voice ") == false) return "";
  const fits = (rows: string[]): string => rows.filter((row: string): boolean => row.split("\n")[1].startsWith(typed)).map((row: string): string => record(row.split("\n")[1].endsWith(" ") ? "option" : "run", row)).join("");
  const current: string = settings.use.split(" ")[0];
  const mark = (name: string): string => name == current ? " · en uso" : "";
  if (typed.startsWith("/voice use ")) return fits(["whisper\n/voice use whisper\nen tu equipo" + mark("whisper"), ...serviceNames().map((name: string): string => {
    const key: string = option(settings.options, "voice_" + name + "_key_env", servicesNamed(name)[0].key);
    return name + "\n/voice use " + name + "\n" + (keyValue(key).length > 0 ? "le envía el audio" : "falta " + key) + mark(name);
  })]);
  if (typed.startsWith("/voice install ")) return fits(whisperModels().map((row: string): string => row.split("\n")[0] + "\n/voice install " + row.split("\n")[0] + "\n" + row.split("\n")[1]));
  return fits(["use\n/voice use \nquién transcribe: whisper o un servicio", "install\n/voice install \nprepara Whisper en tu equipo"]);
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "boot:voice") return ok(watchButton());
  if (service == "key:ctrl+r") return ok(toggle(false, payload.includes("remote ")));
  if (service == "input:audio") return ok(audio(payload));
  if (service == "key:escape") return ok(recording ? (away ? record("listen", "cancel") + record("stop", "voice-file") : record("stop", "voice-record")) + ended(record("notice", "dictado cancelado")) : "");
  if (service == "event:voice-button") return ok(button(payload));
  if (service == "event:voice-record" || service == "event:voice-file") {
    if (payload.startsWith("line\n")) return ok(recording ? heard(payload.substring(5)) : "");
    return ok(recording ? ended(record("error", "dictado: se cortó " + payload.substring(5).trim())) : "");
  }
  if (service == "worker:voice-file") { transcribeFile(settings, chosenBy(payload)); return ok(""); }
  if (service == "worker:voice-record") { dictate(payload); return ok(""); }
  if (service == "complete:voice") {
    const parsed = parseTranscript(payload);
    return parsed.isOk() ? ok(completed(parsed.value().contents[0])) : err<string>(parsed.error());
  }
  if (service == "worker:voice-install") {
    if (knownModel(settings.model)) print(installScript(settings, settings.model));
    return ok("");
  }
  if (service == "secrets:voice") return ok(chosenService(settings).map((one: Service): string => one.key).join(","));
  if (service == "command:voice") return command(payload);
  if (service == "start:voice") return ok(ready() ? "voz: ctrl+r o el botón de los cascos" : "voz: sin instalar (/voice install)");
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  return ok(payload.split("\n").map((text: string): string => text.startsWith("  ") ? line(text.startsWith("  ✗") ? "plain" : "dim", text.trim()) : line(text.includes("sudo") ? "command" : "title", text)).join(""));
}
