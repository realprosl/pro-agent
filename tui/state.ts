// Lo que se ve (entradas) y lo que sabe el modelo (historial de registros).
// Solo este módulo los modifica.
import { appendFileSync, mkdirSync, readFileSync, readdirSync } from "estatic:fs";
import { Signal, signal } from "easy-ui/ui";
import { report } from "./progress";
import { record, parseTranscript, cleanUtf8 } from "../common";

// El texto va en su propia señal: al llegar un trozo de respuesta solo se rehace
// ese mensaje.
export interface Entry { id: number; kind: string; text: Signal<string>; }

const none: Entry[] = [];
export const entries = signal<Entry[]>(none);
let nextId: number = 0;
let roles: string[] = [];
let contents: string[] = [];
let sessionDir: string = "";
let sessionFile: string = "";

export function addEntry(kind: string, text: string): void {
  nextId = nextId + 1;
  const entry: Entry = { id: nextId, kind: kind, text: signal<string>(text) };
  entries.set([...entries.peek(), entry]);
  if (kind == "tool" || kind == "result" || kind == "info" || kind == "error") report(kind, text);
}
export function appendToLast(text: string): void {
  const all: Entry[] = entries.peek();
  if (all.length > 0) all[all.length - 1].text.update((before: string): string => before + text);
}
export function dropLast(): void { entries.set(entries.peek().slice(0, -1)); }
export function clearScreen(): void { entries.set(none); }

// Quien quiere enterarse de lo que se guarda (el gancho session.record). Lo pone main.ts.
let saved: (path: string, role: string, content: string) => void = (path: string, role: string, content: string): void => {};
export function onSaved(tell: (path: string, role: string, content: string) => void): void { saved = tell; }

function save(role: string, content: string): void {
  if (sessionFile.length == 0 || role == "system") return;
  const done = appendFileSync(sessionFile, record(role, content));
  if (done.isOk() == false) { sessionFile = ""; addEntry("error", "no se puede guardar la sesión"); return; }
  const tell = saved;
  tell(sessionFile, role, content);
}

// Algo que se guarda con la sesión pero no ve el modelo.
export function saveNote(role: string, text: string): void { save(role, text); }

// El último uso guardado en la sesión recuperada.
let usageNote: string = "";
export function resumedUsage(): string { return usageNote; }

export function pushRecord(role: string, text: string): void {
  const content: string = cleanUtf8(text);
  roles.push(role);
  contents.push(content);
  save(role, content);
}

// Cambia el prompt del sistema de la conversación en curso.
export function replaceSystem(text: string): void {
  if (roles.length > 0 && roles[0] == "system") contents[0] = cleanUtf8(text);
}

export function transcript(): string {
  const parts: string[] = [];
  for (let i = 0; i < roles.length; i++) parts.push(record(roles[i], contents[i]));
  return parts.join("");
}

// Lo que ocupa la conversación, en bytes.
export function historyBytes(): number {
  let total: number = 0;
  for (const content of contents) total = total + content.length;
  return total;
}

// ¿Se puede cortar la conversación delante del registro `i`? Solo donde empieza un
// turno: una llamada no puede separarse de su respuesta, ni un adjunto de su mensaje.
function startsTurn(i: number): boolean {
  const before: string = roles[i - 1];
  if (roles[i] == "reasoning") return true;
  if (roles[i] == "assistant") return before != "reasoning";
  const file: boolean = before == "image" || before == "file";
  return (roles[i] == "user" || roles[i] == "image" || roles[i] == "file") && file == false;
}

// Dónde cortar para conservar los últimos turnos que quepan en `bytes`: lo de antes se
// resume. Si ni el último cabe, se conserva igual.
export function splitPoint(bytes: number): number {
  let size: number = 0;
  let best: number = 0;
  for (let i = roles.length - 1; i > 0; i--) {
    size = size + contents[i].length;
    if (size > bytes && best > 0) break;
    if (startsTurn(i)) best = i;
  }
  return best;
}
export function historyLength(): number { return roles.length; }

// Los registros anteriores a `end`. Con `light`, los resultados largos van recortados.
export function transcriptUntil(end: number, light: boolean): string {
  const parts: string[] = [];
  for (let i = 0; i < end; i++) {
    const cut: boolean = light && roles[i] == "tool" && contents[i].length > 600;
    parts.push(record(roles[i], cut ? cleanUtf8(contents[i].substring(0, 500)) + "\n[recortado]" : contents[i]));
  }
  return parts.join("");
}

// Cambia lo anterior a `split` por su resumen, en una sesión nueva.
export function replaceHistory(systemPrompt: string, split: number, summary: string): void {
  const keptRoles: string[] = roles.slice(split);
  const keptContents: string[] = contents.slice(split);
  // Si la petición en curso queda en lo resumido, se guarda literal.
  let request: string = "";
  if (keptRoles.includes("user") == false && keptRoles.length > 0) {
    for (let i = 1; i < split; i++) { if (roles[i] == "user") request = contents[i]; }
  }
  newSession(systemPrompt);
  pushRecord("user", "Resumen de la conversación anterior:\n" + summary + (request.length > 0 ? "\n\nLa petición en curso, literal:\n" + request : ""));
  for (let i = 0; i < keptRoles.length; i++) pushRecord(keptRoles[i], keptContents[i]);
}

// Sesiones: una carpeta por proyecto dentro de `base`, un fichero por sesión.
export function openSessions(base: string, project: string): void {
  sessionDir = base + "/" + project.replaceAll("/", "_");
  const made = mkdirSync(sessionDir, { recursive: true });
  if (made.isOk() == false) sessionDir = "";
}

let saving: boolean = true;
/** Para las sesiones que no hay que recuperar (--no-session). */
export function stopSaving(): void { saving = false; }
export function sessionPath(): string { return sessionFile; }

export function newSession(systemPrompt: string): void {
  roles = [];
  contents = [];
  sessionFile = sessionDir.length == 0 || saving == false ? "" : sessionDir + "/" + numberToString(Date.now()) + ".log";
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
  return resumeFile(systemPrompt, sessionDir + "/" + names[names.length - 1]);
}

/** Carga esa sesión, que tiene que ser de este proyecto. */
export function resumeFile(systemPrompt: string, path: string): boolean {
  const name: string = path.substring(sessionDir.length + 1);
  if (sessionDir.length == 0 || path.startsWith(sessionDir + "/") == false || name.includes("/") || name.endsWith(".log") == false) return false;
  usageNote = "";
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
  let files: string[] = [];
  for (let i = 0; i < oldRoles.length; i++) {
    const role: string = oldRoles[i];
    const content: string = cleanUtf8(oldContents[i]);
    if (role == "usage") { usageNote = content; continue; }
    if (role == "tool") {
      if (open.length > 0) open.shift();
    } else if (role != "call") {
      while (open.length > 0) pushRecord("tool", (open.shift() ?? "") + "\ninterrumpido");
    }
    pushRecord(role, content);
    if (role == "call") open.push(content.split("\n")[0]);
    if (role == "image" || role == "file") files.push(content.split("\n")[0]);
    if (role == "user") {
      addEntry("user", content);
      for (const name of files) addEntry("attachment", name);
      files = [];
    }
    if (role == "assistant" && content.length > 0) addEntry("assistant", content);
    if (role == "call") { const p: string[] = content.split("\n"); addEntry("tool", p[1] + " " + p.slice(2).join(" ")); }
    if (role == "tool") addEntry("result", content.substring(content.indexOf("\n") + 1));
  }
  while (open.length > 0) pushRecord("tool", (open.shift() ?? "") + "\ninterrumpido");
  sessionFile = path;
  return true;
}
