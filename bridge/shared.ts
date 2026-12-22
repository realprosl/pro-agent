// Lo que comparten el plugin (plugins/whatsapp.ts) y el proceso que habla con WhatsApp
// (bridge/main.ts). Se entienden por ficheros en ~/.pro-agent/whatsapp y por lo que el
// proceso escribe en su salida:
//
//   on            si existe, hay que estar conectado
//   unlink        el plugin pide desvincular
//   state         cómo está: "connected 34600…", "linking", "disconnected por qué"…
//   allowed       quién puede dar órdenes al agente, un número por línea
//   qr.svg        el código para vincular
//   out/<id>.req  un mensaje por enviar: el destinatario y, desde la segunda línea, el texto
//   out/<id>.res  qué ha pasado: "ok <id>" o "error <por qué>"
//   account/      las claves de la cuenta (librería whatsapp)
//   lock          solo un proceso a la vez, aunque haya varios pro-agent abiertos
//
// Cada línea de la salida son campos separados por tabuladores: state <texto>, qr <texto> y
// message <chat> <nombre> <mío: 1 o 0> <tipo> <texto>.
import process from "estatic:process";
import { existsSync, readFileSync } from "estatic:fs";

export function whatsappFolder(): string { return (process.env["HOME"] ?? "") + "/.pro-agent/whatsapp"; }
export function linked(): boolean { return existsSync(whatsappFolder() + "/on"); }

export function readText(name: string): string {
  const path: string = whatsappFolder() + "/" + name;
  if (existsSync(path) == false) return "";
  const text = readFileSync(path);
  return text.isOk() ? text.value() : "";
}

/** Solo los dígitos de un número o de una dirección: "+34 600…" y "34600…@s.whatsapp.net" son el mismo. */
export function digitsOf(text: string): string {
  const at: number = text.indexOf("@");
  return (at < 0 ? text : text.substring(0, at)).split("").filter((c: string): boolean => c >= "0" && c <= "9").join("");
}
export function allowedNumbers(): string[] { return readText("allowed").split("\n").filter((row: string): boolean => row.length > 0); }

// En una línea, y sin nada que mueva el cursor o cambie colores en el terminal de quien lo lee.
export function escapeField(text: string): string {
  let out: string = "";
  for (let i = 0; i < text.length; i++) {
    const code: number = text.charCodeAt(i);
    const c: string = text.substring(i, i + 1);
    if (c == "\\") out = out + "\\\\";
    else if (c == "\n") out = out + "\\n";
    else if (code >= 32 && code != 127) out = out + c;
    else out = out + " ";
  }
  return out;
}
export function unescapeField(text: string): string {
  let out: string = "";
  for (let i = 0; i < text.length; i++) {
    const c: string = text.substring(i, i + 1);
    if (c != "\\" || i + 1 >= text.length) { out = out + c; continue; }
    i = i + 1;
    const next: string = text.substring(i, i + 1);
    out = out + (next == "n" ? "\n" : next);
  }
  return out;
}
