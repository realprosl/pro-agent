// /voice-deep: lo dictado (plugins/voice.ts) lo transcribe la API de voz de DeepSeek en vez de
// Whisper. Mucho más rápido en un equipo sin tarjeta gráfica, pero le envía el audio.
//
//   command:voice-deep   /voice-deep lo enciende, /voice-deep off vuelve a Whisper. Se recuerda.
//   worker:voice-deep    "send|insert\n<carpeta>": transcribe la grabación, en otro proceso, y la borra
//   event:voice-deep     lo que va diciendo ese proceso
//   secrets:voice-deep   la variable con la clave, que bash no debe ver
import process from "estatic:process";
import { rmSync } from "estatic:fs";
import { option, record, parseTranscript } from "../common";
import { line } from "../views";
import { hasProgram, deepChosen, chooseDeep, voiceFolder } from "../voice/setup";
import { spoken } from "../voice/record";
import { deepTranscribe } from "../voice/deep";

let url: string = "";
let keyEnv: string = "";

@dlexport("plugin_info") function info(): string { return "voice-deep\ncommand:voice-deep,worker:voice-deep,event:voice-deep,secrets:voice-deep\ncommand:voice-deep: dictado con DeepSeek"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  url = option(options, "voice_deep_url", "https://api.deepseek.com/v1/tools/asr");
  keyEnv = option(options, "voice_deep_key_env", "DEEPSEEK_API_KEY");
  return ok("");
}

function transcribe(payload: string): void {
  const eol: number = payload.indexOf("\n");
  const folder: string = payload.substring(eol + 1);
  // Se borra al acabar: que sea de verdad una grabación.
  if (folder.startsWith(voiceFolder() + "/grabando-") == false) return;
  const heard = deepTranscribe(url, keyEnv, folder);
  rmSync(folder, { recursive: true });
  if (heard.isOk() == false) { print("error DeepSeek: " + heard.error() + ". /voice-deep off vuelve a Whisper"); return; }
  const text: string = spoken(heard.value());
  print(text.length > 0 ? payload.substring(0, eol) + " " + text : "notice no se ha entendido nada");
}

// "<registro> <texto>", o "exit\n<errores>" al acabar.
function told(event: string): string {
  if (event.startsWith("line\n") == false) {
    const why: string = event.substring(5).trim();
    return record("status", "") + (why.length > 0 ? record("error", "voice-deep: " + why) : "");
  }
  const text: string = event.substring(5);
  const space: number = text.indexOf(" ");
  return record(text.substring(0, space), text.substring(space + 1)) + record("status", "");
}

function command(text: string): Result<string> {
  if (text == "off") return chooseDeep(false) ? ok("done\nDictado: vuelve a transcribir Whisper, en tu equipo") : err<string>("no se puede escribir en " + voiceFolder());
  if (text.length > 0 && text != "on") return err<string>("uso: /voice-deep · /voice-deep off");
  if ((process.env[keyEnv] ?? "").length == 0) return err<string>("falta la variable de entorno " + keyEnv);
  if (hasProgram("curl") == false) return err<string>("falta curl");
  const before: boolean = deepChosen();
  if (chooseDeep(true) == false) return err<string>("no se puede escribir en " + voiceFolder());
  return ok("done\nDictado: " + (before ? "ya transcribe" : "ahora transcribe") + " DeepSeek\nctrl+r o el botón de los cascos, como siempre\nEl audio se envía a DeepSeek · /voice-deep off vuelve a Whisper");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "worker:voice-deep") { transcribe(payload); return ok(""); }
  if (service == "event:voice-deep") return ok(told(payload));
  if (service == "secrets:voice-deep") return ok(keyEnv);
  if (service == "command:voice-deep") {
    const parsed = parseTranscript(payload);
    return parsed.isOk() ? command(parsed.value().contents[0].trim()) : err<string>(parsed.error());
  }
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  return ok(payload.split("\n").map((text: string, i: number): string => line(i == 0 ? "title" : "dim", text)).join(""));
}
