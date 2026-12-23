// Lo que devuelve una herramienta. Si es largo se guarda entero en un fichero y al
// modelo le llegan el principio, el final y dónde está el resto: puede leerlo con read
// o buscar en él con grep.
import { appendFileSync, mkdirSync, writeFileSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { charStart } from "../common";
import { outputsFolder } from "../paths";

const maxText: number = 30000;
const headSize: number = 8000;
const tailSize: number = 16000;
const maxFile: number = 52428800;
const keepDays: number = 7;

let text: string = "";        // mientras cabe
let head: string = "";
let tail: string = "";
let total: number = 0;
let spilled: boolean = false;
let file: string = "";        // "" si no se pudo crear
let count: number = 0;

export function beginOutput(): void {
  text = "";
  head = "";
  tail = "";
  total = 0;
  spilled = false;
  file = "";
}

function lastOf(value: string, size: number): string {
  return value.length <= size ? value : value.substring(charStart(value, value.length - size));
}

export function addOutput(chunk: string): void {
  total = total + chunk.length;
  if (spilled == false) {
    text = text + chunk;
    if (text.length <= maxText) return;
    spilled = true;
    count = count + 1;
    mkdirSync(outputsFolder(), { recursive: true });
    file = outputsFolder() + "/salida-" + numberToString(Date.now()) + "-" + numberToString(count) + ".txt";
    // Puede llevar cualquier cosa: solo para su dueño, desde antes de escribir.
    spawnSync("/bin/sh", ["-c", "umask 077; : > \"$1\"", "sh", file]);
    if (writeFileSync(file, text).isOk() == false) file = "";
    head = text.substring(0, charStart(text, headSize));
    tail = lastOf(text, tailSize);
    text = "";
    return;
  }
  if (file.length > 0 && total <= maxFile && appendFileSync(file, chunk).isOk() == false) file = "";
  tail = lastOf(tail + chunk, tailSize);
}

// Quien repasa el fichero antes de decir dónde está. Lo pone agent.ts; false si ha habido que borrarlo.
let review: (path: string) => boolean = (path: string): boolean => true;
export function setReview(check: (path: string) => boolean): void { review = check; }

export function endOutput(): string {
  if (spilled == false) return text;
  const check = review;
  if (file.length > 0 && check(file) == false) file = "";
  const missing: number = Math.max(0, total - head.length - tail.length);
  const where: string = file.length == 0 ? "no se ha podido guardar" : (total > maxFile ? "los primeros 50 MB están en " : "la salida entera está en ") + file + "; léela con read (offset y limit) o busca en ella con grep";
  return head + "\n\n[… faltan aquí " + numberToString(missing) + " bytes: " + where + "]\n\n" + tail;
}

// Lo mismo para un texto que ya está entero.
export function shorten(value: string): string {
  if (value.length <= maxText) return value;
  beginOutput();
  addOutput(value);
  return endOutput();
}

// Al arrancar: las salidas de hace más de una semana sobran.
export function cleanOutputs(): void {
  spawnSync("find", [outputsFolder(), "-maxdepth", "1", "-type", "f", "-name", "salida-*.txt", "-mtime", "+" + numberToString(keepDays), "-delete"]);
}
