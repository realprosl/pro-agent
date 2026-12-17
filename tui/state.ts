// Lo que se ve (entradas) y lo que sabe el modelo (historial de registros).
// Solo este módulo los modifica.
import { appendFileSync, mkdirSync, readFileSync, readdirSync } from "estatic:fs";
import { record, parseTranscript } from "../common";

export class Entry { kind: string; text: string; constructor(kind: string, text: string) { this.kind = kind; this.text = text; } }

let entries: Entry[] = [];
let roles: string[] = [];
let contents: string[] = [];
let version: number = 0;          // cambia al vaciar la pantalla (invalida cachés)
let sessionDir: string = "";
let sessionFile: string = "";

export function entryCount(): number { return entries.length; }
export function entryKind(i: number): string { return entries[i].kind; }
export function entryText(i: number): string { return entries[i].text; }
export function screenVersion(): number { return version; }

export function addEntry(kind: string, text: string): void { entries.push(new Entry(kind, text)); }
export function appendToLast(text: string): void {
  if (entries.length > 0) entries[entries.length - 1].text = entries[entries.length - 1].text + text;
}
export function clearScreen(): void { entries = []; version = version + 1; }

function save(role: string, content: string): void {
  if (sessionFile.length == 0 || role == "system") return;
  const done = appendFileSync(sessionFile, record(role, content));
  if (done.isOk() == false) { sessionFile = ""; addEntry("error", "no se puede guardar la sesión"); }
}

export function pushRecord(role: string, content: string): void {
  roles.push(role);
  contents.push(content);
  save(role, content);
}

export function transcript(): string {
  const parts: string[] = [];
  for (let i = 0; i < roles.length; i++) parts.push(record(roles[i], contents[i]));
  return parts.join("");
}

export function historyLength(): number { return roles.length; }

// Sesiones: una carpeta por proyecto dentro de `base`, un fichero por sesión.
export function openSessions(base: string, project: string): void {
  sessionDir = base + "/" + project.replaceAll("/", "_");
  const made = mkdirSync(sessionDir, { recursive: true });
  if (made.isOk() == false) sessionDir = "";
}

export function newSession(systemPrompt: string): void {
  roles = [];
  contents = [];
  sessionFile = sessionDir.length == 0 ? "" : sessionDir + "/" + numberToString(Date.now()) + ".log";
  pushRecord("system", systemPrompt);
}

// Carga la sesión más reciente. Devuelve false si no hay ninguna.
export function resumeSession(systemPrompt: string): boolean {
  if (sessionDir.length == 0) return false;
  const found = readdirSync(sessionDir);
  if (found.isOk() == false) return false;
  const names: string[] = [];
  for (const name of found.value()) { if (name.endsWith(".log")) names.push(name); }
  if (names.length == 0) return false;
  names.sort();
  const path: string = sessionDir + "/" + names[names.length - 1];
  const data = readFileSync(path);
  if (data.isOk() == false) return false;
  const parsed = parseTranscript(data.value());
  if (parsed.isOk() == false) return false;
  const oldRoles: string[] = parsed.value().roles;
  const oldContents: string[] = parsed.value().contents;

  sessionFile = "";
  roles = [];
  contents = [];
  pushRecord("system", systemPrompt);
  // Una sesión cortada a medias puede dejar llamadas sin respuesta: la API las
  // rechaza, así que se contestan como interrumpidas.
  const open: string[] = [];
  for (let i = 0; i < oldRoles.length; i++) {
    const role: string = oldRoles[i];
    const content: string = oldContents[i];
    if (role == "tool") {
      if (open.length > 0) open.shift();
    } else if (role != "call") {
      while (open.length > 0) pushRecord("tool", (open.shift() ?? "") + "\ninterrumpido");
    }
    pushRecord(role, content);
    if (role == "call") open.push(content.split("\n")[0]);
    if (role == "user") addEntry("user", content);
    if (role == "assistant" && content.length > 0) addEntry("assistant", content);
    if (role == "call") { const p: string[] = content.split("\n"); addEntry("tool", p[1] + " " + p.slice(2).join(" ")); }
    if (role == "tool") addEntry("result", content.substring(content.indexOf("\n") + 1));
  }
  while (open.length > 0) pushRecord("tool", (open.shift() ?? "") + "\ninterrumpido");
  sessionFile = path;
  return true;
}
