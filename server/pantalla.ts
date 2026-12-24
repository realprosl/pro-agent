// La lista de proyectos: la misma en el navegador y en un terminal (--connect).
import { Style, View, component, go, signal, useKey, useSignal, theme, FILL, Box, Button, Column, Empty, Heading, Muted, Row, Text, TextInput } from "easy-ui/ui";

import { Web } from "easy-ui/html";
import child_process from "estatic:child_process";
import { mkdirSync } from "estatic:fs";
import { Project, Wanted, addProject, findProject, forgetProject, projects, readWanted } from "./projects";
import { Status, startProject, statusOf, stopProject } from "./children";

let base: string = "";
/** Dónde van los que se clonan o se crean. */
export function setBase(path: string): void { base = path; }

// Lo último que ha pasado al añadir uno. Es de todas las pantallas: clonar puede tardar.
const busy = signal<string>("");
const problem = signal<string>("");
// El runtime destruye un proceso que nadie guarda.
let cloning: ChildProcess[] = [];

function clase(name: string): Style[] { return [new Web({ className: name })]; }

function described(s: Status): string {
  if (s.state == "" || s.state == "stopped") return "parado";
  if (s.state == "failed") return "se ha cerrado";
  if (s.state == "starting") return "arrancando";
  if (s.state == "idle") return "en espera";
  return s.state == "confirm" ? "pide permiso" : "trabajando";
}
function isOn(s: Status): boolean { return s.state != "" && s.state != "stopped" && s.state != "failed"; }

function open(name: string): void {
  const project = findProject(name);
  if (project === undefined) return;
  startProject(project);
  go("/p/" + name + "/");
}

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
function add(text: string): boolean {
  if (busy.peek().length > 0) return false;
  const wanted = readWanted(text, base);
  if (wanted.isOk() == false) { problem.set(wanted.error()); return false; }
  problem.set("");
  if (wanted.value().kind == "clone") { clone(wanted.value()); return true; }
  if (wanted.value().kind == "new" && mkdirSync(wanted.value().path, { recursive: true }).isOk() == false) { problem.set("no se puede crear " + wanted.value().path); return false; }
  finish(wanted.value().path);
  return problem.peek().length == 0;
}

function Proyecto(project: Project): View {
  const t = theme();
  const name: string = project.name;
  const now: Status = statusOf(name);
  return Column({ width: FILL, style: clase("proyecto") },
    Row({ gap: 2, style: clase("proyecto-fila") },
      Button({ onPress: () => { open(name); } }, Text(name)),
      Text(described(now), { color: now.state == "confirm" ? t.warning : now.state == "failed" ? t.danger : isOn(now) ? t.success : t.muted }),
      isOn(now)
        ? Button({ ghost: true, onPress: () => { stopProject(name); } }, Text("parar"))
        : Button({ ghost: true, onPress: () => { forgetProject(name); } }, Text("quitar de la lista"))),
    Muted(project.path),
    now.state == "failed" ? Text(now.problem, { color: t.danger }) : Empty());
}

function Nuevo(): View {
  const typed = useSignal("");
  return Box({ width: FILL, title: "Añadir (enter)" },
    TextInput({ bind: typed, width: FILL, placeholder: "/ruta, usuario/repo o un nombre nuevo", onSubmit: (text: string) => { if (add(text)) typed.set(""); } }));
}

function Aviso(): View {
  const t = theme();
  if (busy.get().length > 0) return Muted(busy.get());
  return problem.get().length > 0 ? Text(problem.get(), { color: t.danger }) : Empty();
}

function Lista(): View {
  const all: Project[] = projects.get();
  if (all.length == 0) return Muted("Aún no hay ninguno. Escribe abajo una carpeta de este equipo, un repositorio que clonar o el nombre de uno nuevo.");
  return Column({ width: FILL, gap: 1 }, ...all.map((p: Project): View => component(p.name, () => Proyecto(p))));
}

export function Portada(): View {
  useKey("escape", () => { problem.set(""); });
  return Column({ width: FILL, gap: 1, style: clase("portada") },
    Heading("pro-agent · proyectos"),
    component("lista", Lista),
    component("nuevo", Nuevo),
    component("aviso", Aviso),
    Muted("tab mueve · enter abre · ctrl+c sale"));
}

export const estilo: string = `
.portada{max-width:46rem;margin:0 auto;padding:1.25rem;box-sizing:border-box}
.proyecto{background:var(--ui-surface);border-radius:.8rem;padding:.8rem 1rem;box-sizing:border-box}
.proyecto-fila{align-items:center;flex-wrap:wrap}
`;
