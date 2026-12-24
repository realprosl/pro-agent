// Transcribe con la API de voz de DeepSeek (POST multipart con el WAV; responde {"text": …}).
// Es un servicio aparte del modelo de chat, que no admite audio, pero va con la misma clave.
import JSON from "estatic:json";
import { spawnSync } from "estatic:child_process";
import { jsonObjectGet, jsonAsString, jsonIsString, jsonIsObject } from "estatic:json";

// La clave llega a curl por su entrada: en los argumentos la vería cualquiera con ps. Es la exportada o la guardada (keys.ts).
const upload: string = "cd \"$1\" && printf 'header = \"Authorization: Bearer %s\"\\n' \"$(printenv \"$2\" || sed -n \"s/^$2=//p\" \"$HOME/.pro-agent/keys\")\" | curl -K - -sS --connect-timeout 5 --max-time 30 -F 'file=@dictado.wav;type=audio/wav' -w '\\n%{http_code}' \"$3\"";

function field(value: constRef<JsonValue>, name: string): string {
  if (jsonIsObject(value) == false) return "";
  const found: JsonValue = jsonObjectGet(value, name);
  return jsonIsString(found) ? jsonAsString(found) : "";
}

function reason(status: string, body: constRef<JsonValue>): string {
  if (status == "401") return "la clave no vale";
  if (status == "402") return "no queda saldo";
  if (status == "429" || status == "503") return "está saturado";
  const told: string = jsonIsObject(body) ? field(jsonObjectGet(body, "error"), "message") : "";
  return "error " + status + (told.length > 0 ? ": " + told.replaceAll("\n", " ") : "");
}

// Transcribe `folder`/dictado.wav.
export function deepTranscribe(url: string, keyEnv: string, folder: string): Result<string> {
  const done = spawnSync("/bin/sh", ["-c", upload, "sh", folder, keyEnv, url]);
  if (done.status != 0) return err<string>("no responde (" + done.stderr.trim().replaceAll("\n", " ") + ")");
  const cut: number = done.stdout.lastIndexOf("\n");
  const status: string = done.stdout.substring(cut + 1);
  const parsed = JSON.parse<JsonValue>(done.stdout.substring(0, cut));
  if (parsed.isOk() == false) return err<string>("respuesta no válida (" + status + ")");
  if (status != "200") return err<string>(reason(status, parsed.value()));
  return ok(field(parsed.value(), "text"));
}
