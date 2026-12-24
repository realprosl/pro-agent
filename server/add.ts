// Añadir un proyecto a la lista: una carpeta, un repositorio que se clona o una carpeta nueva.
import child_process from "estatic:child_process";
import { mkdirSync } from "estatic:fs";
import { signal } from "easy-ui/ui";
import { Wanted, addProject, readWanted } from "./projects";

let base: string = "";
/** Dónde van los que se clonan o se crean. */
export function setBase(path: string): void { base = path; }

// Lo último que ha pasado al añadir uno. Es de todas las pantallas: clonar puede tardar.
export const busy = signal<string>("");
export const problem = signal<string>("");
// El runtime destruye un proceso que nadie guarda.
let cloning: ChildProcess[] = [];

function finish(path: string): void {
  busy.set("");
  const made = addProject(path);
  problem.set(made.isOk() ? "" : made.error());
}

function clone(wanted: Wanted): void {
  busy.set("clonando " + wanted.source + "…");
  const path: string = wanted.path;
  const made: ChildProcess = child_process.spawn("/bin/sh", ["-c", "mkdir -p -- \"$(dirname -- \"$2\")\" && GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND='ssh -o BatchMode=yes' exec git clone -q -- \"$1\" \"$2\" </dev/null", "sh", wanted.source, path]);
  cloning = [made];
  noteErrors(made);
  made.on("close", (code: number) => {
    cloning = [];
    if (code == 0) { finish(path); return; }
    busy.set("");
    problem.set("no se ha podido clonar: " + cloneErrors.trim());
  });
}
let cloneErrors: string = "";
function noteErrors(child: ChildProcess): void {
  cloneErrors = "";
  child.stderr.on("data", (chunk: string) => { cloneErrors = (cloneErrors + chunk).slice(-1000); });
}

// Devuelve si se ha entendido, para vaciar el campo.
export function add(text: string): boolean {
  if (busy.peek().length > 0) return false;
  const wanted = readWanted(text, base);
  if (wanted.isOk() == false) { problem.set(wanted.error()); return false; }
  problem.set("");
  if (wanted.value().kind == "clone") { clone(wanted.value()); return true; }
  if (wanted.value().kind == "new" && mkdirSync(wanted.value().path, { recursive: true }).isOk() == false) { problem.set("no se puede crear " + wanted.value().path); return false; }
  finish(wanted.value().path);
  return problem.peek().length == 0;
}
