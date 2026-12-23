// Adjuntar a un mensaje imágenes y archivos. Servicios:
//
//   input:paste      lo pegado. Una ruta (lo que pega el terminal al soltar un fichero) se
//                    adjunta si es una imagen y, si no, pasa a @ruta; un texto enorme va
//                    como adjunto en vez de llenar la entrada
//   input:clipboard  lee el portapapeles: una imagen o texto
//   input:message    adjunta cada @ruta que exista del mensaje (@"con espacios")
//   command:attach   /attach ruta
//   complete:attach  los ficheros que encajan con la @ruta que se está escribiendo
//
// Las imágenes se copian a ~/.pro-agent/attachments para que la sesión se pueda
// recuperar aunque se borre la captura.
import process from "estatic:process";
import { readFileSync, copyFileSync, mkdirSync, readdirSync, statSync, rmSync } from "estatic:fs";
import { basename } from "estatic:path";
import { spawnSync } from "estatic:child_process";
import { option, record, page, parseTranscript, charStart, cleanUtf8 } from "../common";
import { realPath } from "../paths";

const maxImage: number = 10485760;
const maxText: number = 4194304;
const maxPaste: number = 100000;
const longLines: number = 8;
const longText: number = 2000;
let root: string = ".";
let copies: number = 0;
let captures: number = 0;

@dlexport("plugin_info") function info(): string { return "attach\ninput:paste,input:clipboard,input:message,command:attach,complete:attach\ncommand:attach: adjunta un archivo"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  root = realPath(option(options, "tool_root", "."));
  if (root.length == 0) return err<string>("tool_root no existe");
  return ok("");
}

function home(): string { return process.env["HOME"] ?? ""; }

function isFile(path: string): boolean {
  const found = statSync(path);
  return found.isOk() && found.value().isDirectory() == false;
}

// El tipo por los primeros bytes: la extensión puede mentir.
function imageType(data: constRef<string>): string {
  if (data.length > 8 && data.charCodeAt(0) == 137 && data.substring(1, 4) == "PNG") return "png";
  if (data.length > 3 && data.charCodeAt(0) == 255 && data.charCodeAt(1) == 216 && data.charCodeAt(2) == 255) return "jpeg";
  if (data.startsWith("GIF8")) return "gif";
  if (data.startsWith("RIFF") && data.substring(8, 12) == "WEBP") return "webp";
  return "";
}

function imageRecord(path: string, format: string, name: string): string {
  const folder: string = home() + "/.pro-agent/attachments";
  mkdirSync(folder, { recursive: true });
  copies = copies + 1;
  const copy: string = folder + "/" + numberToString(Date.now()) + "-" + numberToString(copies) + "." + format;
  const done = copyFileSync(path, copy);
  if (done.isOk() == false) return record("error", "no se puede guardar la imagen en " + folder);
  return record("image", name + "\nimage/" + format + "\n" + copy);
}

// El registro de un fichero: una imagen, un texto o, si es otra cosa, dónde está.
function fileRecord(path: string, shown: string): string {
  const found = statSync(path);
  if (found.isOk() == false || found.value().isDirectory()) return record("error", "no es un archivo: " + shown);
  const size: number = found.value().size;
  if (size > maxImage) return record("error", shown + " es demasiado grande para adjuntarlo (" + numberToString(Math.round(size / 1048576)) + " MB)");
  const data = readFileSync(path);
  if (data.isOk() == false) return record("error", "no se puede leer: " + shown);
  const format: string = imageType(data.value());
  if (format.length > 0) return imageRecord(path, format, basename(path));
  const real: string = realPath(path);
  if (size > maxText || data.value().includes(String.fromCharCode(0)) || cleanUtf8(data.value()) != data.value()) {
    return record("file", shown + "\n(archivo binario de " + numberToString(size) + " bytes en " + real + "; ábrelo con bash si hace falta)");
  }
  return record("file", shown + "\n" + page(data.value(), 1, 0));
}

// %20 y compañía. printf entiende bytes en octal; String.fromCharCode, no.
function decode(url: string): string {
  const parts: string[] = url.replaceAll("\\", "\\\\").split("%");
  const digits: string = "0123456789abcdef";
  let out: string = parts[0];
  for (let i = 1; i < parts.length; i++) {
    const high: number = digits.indexOf(parts[i].substring(0, 1).toLowerCase());
    const low: number = digits.indexOf(parts[i].substring(1, 2).toLowerCase());
    if (parts[i].length < 2 || high < 0 || low < 0) { out = out + "%" + parts[i]; continue; }
    const byte: number = high * 16 + low;
    out = out + "\\0" + numberToString(Math.floor(byte / 64)) + numberToString(Math.floor(byte / 8) % 8) + numberToString(byte % 8) + parts[i].substring(2);
  }
  return spawnSync("printf", ["%b", out]).stdout;
}

// Las rutas de un texto que no es más que eso: absolutas, existentes y escritas como
// las pegan los terminales ("a\\ b", 'a b' o file:///a%20b). Vacío si es otra cosa.
function droppedPaths(text: string): string[] {
  const none: string[] = [];
  const out: string[] = [];
  if (text.includes("\n") && text.startsWith("file://") == false) return none;
  if (text.length > 4000) return none;
  if (isFile(text) && text.startsWith("/")) return [text];
  let word: string = "";
  let quote: string = "";
  for (let i = 0; i <= text.length; i++) {
    const c: string = i < text.length ? text.charAt(i) : " ";
    if (quote.length > 0 && i < text.length) { if (c == quote) quote = ""; else word = word + c; continue; }
    if (c == "'" || c == "\"") { quote = c; continue; }
    if (c == "\\" && i + 1 < text.length) { i = i + 1; word = word + text.charAt(i); continue; }
    if (c != " " && c != "\n") { word = word + c; continue; }
    if (word.length == 0) continue;
    const path: string = word.startsWith("file://") ? decode(word.substring(7)) : word;
    if (path.startsWith("/") == false || isFile(path) == false) return none;
    out.push(path);
    word = "";
  }
  return quote.length > 0 ? none : out;
}

function mention(path: string): string {
  const shown: string = path.startsWith(root + "/") ? path.substring(root.length + 1) : path;
  return shown.includes(" ") ? "@\"" + shown + "\" " : "@" + shown + " ";
}

function isImage(path: string): boolean {
  const found = statSync(path);
  if (found.isOk() == false || found.value().size > maxImage) return false;
  const data = readFileSync(path);
  return data.isOk() && imageType(data.value()).length > 0;
}

function paste(text: string): string {
  const trimmed: string = text.trim();
  let out: string = "";
  for (const path of droppedPaths(trimmed)) out = out + (isImage(path) ? fileRecord(path, path) : record("text", mention(path)));
  if (out.length > 0) return out;
  const count: number = trimmed.split("\n").length;
  if (count <= longLines && trimmed.length <= longText) return "";
  const cut: boolean = text.length > maxPaste;
  const kept: string = cut ? text.substring(0, charStart(text, maxPaste)) + "\n[recortado: se pegaron " + numberToString(text.length) + " bytes]" : text;
  return record("file", "texto pegado (" + numberToString(count) + (count == 1 ? " línea" : " líneas") + ")\n" + kept);
}

// Escribe la imagen del portapapeles en $1 y dice "image", o "text" y el texto.
const readClipboard: string = `
if [ "$(uname -s)" = Darwin ]; then
  osascript -e 'on run argv' -e 'set d to the clipboard as «class PNGf»' -e 'set h to open for access POSIX file (item 1 of argv) with write permission' -e 'write d to h' -e 'close access h' -e 'end run' "$1" >/dev/null 2>&1
  if [ -s "$1" ]; then echo image; else echo text; pbpaste; fi
elif [ -n "$WAYLAND_DISPLAY" ] && command -v wl-paste >/dev/null; then
  type=$(wl-paste --list-types 2>/dev/null | grep -m1 -E '^image/(png|jpeg|webp|gif)$')
  if [ -n "$type" ] && wl-paste --type "$type" > "$1" && [ -s "$1" ]; then echo image; else echo text; wl-paste --no-newline 2>/dev/null; fi
elif [ -n "$DISPLAY" ] && command -v xclip >/dev/null; then
  type=$(xclip -selection clipboard -t TARGETS -o 2>/dev/null | grep -m1 -E '^image/(png|jpeg|webp|gif)$')
  if [ -n "$type" ] && xclip -selection clipboard -t "$type" -o > "$1" && [ -s "$1" ]; then echo image; else echo text; xclip -selection clipboard -o 2>/dev/null; fi
else exit 3; fi
exit 0`;

function clipboard(): Result<string> {
  const made = spawnSync("mktemp", []);
  if (made.status != 0) return err<string>("no se puede crear un fichero temporal");
  const path: string = made.stdout.trim();
  const r = spawnSync("/bin/sh", ["-c", readClipboard, "sh", path]);
  let reply: string = "";
  if (r.stdout.startsWith("image")) {
    const data = readFileSync(path);
    const format: string = data.isOk() ? imageType(data.value()) : "";
    if (format.length == 0) reply = record("error", "la imagen del portapapeles no es PNG, JPEG, GIF ni WebP");
    else if (data.value().length > maxImage) reply = record("error", "la imagen del portapapeles es demasiado grande");
    else {
      captures = captures + 1;
      reply = imageRecord(path, format, "captura " + numberToString(captures));
    }
  }
  rmSync(path);
  if (r.status == 3) return err<string>("para leer el portapapeles hace falta wl-clipboard (Wayland) o xclip (X11); por SSH no se puede");
  if (reply.length > 0) return ok(reply);
  const text: string = r.stdout.startsWith("text\n") ? r.stdout.substring(5) : "";
  if (text.trim().length == 0) return err<string>("el portapapeles está vacío");
  const handled: string = paste(text);
  return ok(handled.length > 0 ? handled : record("text", text));
}

function absolute(path: string): string {
  if (path.startsWith("~/")) return home() + path.substring(1);
  return path.startsWith("/") ? path : root + "/" + path;
}

// Las @rutas del mensaje. Lo que no exista (un @usuario) se deja como texto.
function mentioned(text: string): string {
  const seen: string[] = [];
  let out: string = "";
  let at: number = text.indexOf("@");
  while (at >= 0) {
    const before: string = at == 0 ? " " : text.charAt(at - 1);
    let name: string = "";
    if (before == " " || before == "\n" || before == "(") {
      if (text.charAt(at + 1) == "\"") {
        const end: number = text.indexOf("\"", at + 2);
        if (end > 0) name = text.substring(at + 2, end);
      } else {
        let end: number = at + 1;
        while (end < text.length && text.charAt(end) != " " && text.charAt(end) != "\n") end = end + 1;
        name = text.substring(at + 1, end);
        // "mira @a.py, y…": la puntuación del final no es del nombre.
        while (name.length > 0 && isFile(absolute(name)) == false && ",.;:)?!".includes(name.charAt(name.length - 1))) name = name.substring(0, name.length - 1);
      }
    }
    if (name.length > 0 && seen.includes(name) == false && isFile(absolute(name))) {
      seen.push(name);
      out = out + fileRecord(absolute(name), name);
    }
    at = text.indexOf("@", at + 1);
  }
  return out;
}

const maxFiles: number = 50;
// La última carpeta leída: con cada letra se pregunta otra vez por la misma.
let listed: string = "";
let listedAt: number = 0;
let entries: string[] = [];

function readFolder(path: string): string[] {
  if (path == listed && Date.now() - listedAt < 3000) return entries;
  const found = readdirSync(path);
  listed = path;
  listedAt = Date.now();
  entries = found.isOk() ? found.value() : [];
  return entries;
}

function sizeText(bytes: number): string {
  if (bytes < 1024) return numberToString(bytes) + " B";
  return bytes < 1048576 ? numberToString(Math.round(bytes / 1024)) + " KB" : numberToString(Math.round(bytes / 1048576)) + " MB";
}

// Lo que hay para `path` a medio escribir. `before` es la línea hasta ahí.
function files(path: string, before: string, mentioning: boolean, quoted: boolean): string {
  const slash: number = path.lastIndexOf("/");
  const folder: string = path.substring(0, slash + 1);
  const start: string = path.substring(slash + 1).toLowerCase();
  // Los ocultos, solo si se piden.
  const fits: string[] = readFolder(absolute(folder)).filter((name: string): boolean => name.toLowerCase().startsWith(start) && (name.startsWith(".") == false || start.startsWith(".")) && name.includes("\n") == false);
  const whole: string = path.substring(slash + 1);
  return [...fits.filter((name: string): boolean => name == whole), ...fits.filter((name: string): boolean => name != whole)].slice(0, maxFiles).map((name: string): string => {
    const found = statSync(absolute(folder + name));
    const inside: boolean = found.isOk() && found.value().isDirectory();
    const full: string = folder + name + (inside ? "/" : "");
    const quote: string = mentioning && (quoted || full.includes(" ")) ? "\"" : "";
    // Una carpeta se deja abierta para seguir por dentro.
    const text: string = before + (mentioning ? "@" + quote : "") + full + (inside ? "" : mentioning ? quote + " " : "");
    return record(mentioning || inside ? "option" : "run", name + (inside ? "/" : "") + "\n" + text + "\n" + (inside ? "carpeta" : found.isOk() ? sizeText(found.value().size) : ""));
  }).join("");
}

function completed(typed: string): string {
  if (typed.startsWith("/attach ")) return files(typed.substring(8), "/attach ", false, false);
  const quote: number = typed.lastIndexOf("@\"");
  const open: boolean = quote >= 0 && typed.indexOf("\"", quote + 2) < 0;
  const at: number = open ? quote : Math.max(typed.lastIndexOf(" "), typed.lastIndexOf("(")) + 1;
  if (typed.charAt(at) != "@" || (at > 0 && " (".includes(typed.charAt(at - 1)) == false)) return "";
  return files(typed.substring(at + (open ? 2 : 1)), typed.substring(0, at), true, open);
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "input:paste") return ok(paste(payload));
  if (service == "input:clipboard") return clipboard();
  if (service == "input:message") return ok(mentioned(payload));
  if (service == "complete:attach") {
    const parsed = parseTranscript(payload);
    return parsed.isOk() ? ok(completed(parsed.value().contents[0])) : err<string>(parsed.error());
  }
  if (service == "command:attach") {
    const parsed = parseTranscript(payload);
    if (parsed.isOk() == false) return err<string>(parsed.error());
    const text: string = parsed.value().contents[0].trim();
    if (text.length == 0) return err<string>("uso: /attach ruta (o escribe @ruta en el mensaje, o pega una imagen con ctrl+v)");
    const path: string = absolute(text);
    if (isFile(path) == false) return err<string>("no es un archivo: " + text);
    return ok("attach\n" + fileRecord(path, text));
  }
  return err<string>("servicio desconocido: " + service);
}
