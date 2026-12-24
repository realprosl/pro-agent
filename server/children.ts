// Un pro-agent por proyecto, cada uno en su proceso. Escuchan solo en este equipo, cada uno con una clave
// inventada que le llega por la entrada: no sale ni en su línea de órdenes ni en su entorno. Si el servidor
// desaparece se cierra esa entrada y acaban.
//
// Lo que escriben: "ready <puerto>" al empezar a escuchar y "state <fase>" con cada cambio (tui/agent.ts).
import child_process from "estatic:child_process";
import { randomBytes, toHex } from "estatic:crypto";
import { parseInt } from "estatic:number";
import { signal } from "easy-ui/ui";
import { Forward } from "easy-ui/html";
import { Project, projects, rememberOn } from "./projects";

export interface Status { name: string; state: string; problem: string; }
const none: Status[] = [];
/** Cómo está cada uno: starting, una fase del agente, stopped (lo ha parado la persona) o failed. */
export const statuses = signal<Status[]>(none);

class Child { id: number = 0; port: number = 0; key: string = ""; line: string = ""; errors: string = ""; }
let running: Map<string, rc<Child>> = new Map<string, rc<Child>>();
// El runtime destruye un proceso que nadie guarda.
let processes: Map<string, ChildProcess> = new Map<string, ChildProcess>();
let nextId: number = 0;
let program: string = "";
let extra: string[] = [];

/** `path` es build/pro-agent; `args`, lo que se les pasa a todos. */
export function setProgram(path: string, args: string[]): void { program = path; extra = args; }

export function statusOf(name: string): Status {
  for (const one of statuses.get()) { if (one.name == name) return one; }
  return { name: name, state: "", problem: "" };
}
function setStatus(name: string, state: string, problem: string): void {
  statuses.set([...statuses.peek().filter((s: Status): boolean => s.name != name), { name: name, state: state, problem: problem }]);
}

function heard(name: string, id: number, chunk: string): void {
  const found = running.get(name);
  if (found === undefined || found.id != id) return;
  let child: rc<Child> = found;
  const lines: string[] = (child.line + chunk).split("\n");
  child.line = lines[lines.length - 1];
  let state: string = "";
  for (let i = 0; i + 1 < lines.length; i++) {
    const text: string = lines[i];
    if (text.startsWith("ready ")) { child.port = parseInt(text.substring(6)); state = "idle"; }
    else if (text.startsWith("state ") && child.port > 0) state = text.substring(6);
  }
  if (state.length > 0) setStatus(name, state, "");
}

function ended(name: string, id: number): void {
  const found = running.get(name);
  if (found === undefined || found.id != id) return;
  const why: string = found.errors.trim();
  running.delete(name);
  processes.delete(name);
  setStatus(name, "failed", why.length > 0 ? why.split("\n").slice(-5).join("\n") : "se ha cerrado");
}

/** Lo arranca si no lo está. */
export function startProject(project: Project): void {
  const name: string = project.name;
  if (running.get(name) !== undefined) return;
  nextId = nextId + 1;
  const id: number = nextId;
  let child: rc<Child> = new Child();
  child.id = id;
  child.key = toHex(randomBytes(24));
  running.set(name, child);
  setStatus(name, "starting", "");
  rememberOn(name, true);
  let made: ChildProcess = child_process.spawn("/bin/sh", ["-c", "cd -- \"$1\" || exit 1; shift; PRO_AGENT_HUB=1 exec \"$@\"", "sh", project.path, program, "--hub", "--continue", ...extra]);
  made.stdout.on("data", (chunk: string) => { heard(name, id, chunk); });
  made.stderr.on("data", (chunk: string) => {
    const now = running.get(name);
    if (now === undefined || now.id != id) return;
    let mine: rc<Child> = now;
    mine.errors = (mine.errors + chunk).slice(-2000);
  });
  made.on("close", (code: number) => { ended(name, id); });
  made.stdin.write(child.key + "\n");
  processes.set(name, made);
}

/** Lo cierra, con lo que tuviera en marcha. No vuelve a arrancar hasta que se abra desde la lista. */
export function stopProject(name: string): void {
  const found = processes.get(name);
  running.delete(name);
  if (found !== undefined) { let input: ProcessWritable = found.stdin; input.end(); }
  // Se guarda un rato: sin nadie que lo guarde moriría de golpe.
  setTimeout(() => { if (running.get(name) === undefined) processes.delete(name); }, 3000);
  setStatus(name, "stopped", "");
  rememberOn(name, false);
}

export function startAll(): void {
  const wanted: Project[] = projects.peek().filter((p: Project): boolean => p.on);
  for (let i = 0; i < wanted.length; i++) { const one: Project = wanted[i]; startProject(one); }
}

/** Quién atiende una ruta: "/p/<nombre>/…". */
export function route(path: string): Forward | undefined {
  if (path.startsWith("/p/") == false) return undefined;
  const name: string = path.substring(3).split("/")[0];
  const base: string = "/p/" + name;
  const wanted: Project[] = projects.peek().filter((p: Project): boolean => p.name == name);
  if (wanted.length == 0) return { port: 0, token: "", base: base, problem: "No hay ningún proyecto que se llame " + name + "." };
  const child = running.get(name);
  if (child !== undefined) return { port: child.port, token: child.key, base: base, problem: "" };
  const now: Status = statusOf(name);
  // Una página que se quedó abierta no lo arranca otra vez sin que nadie lo pida.
  if (now.state == "stopped") return { port: 0, token: "", base: base, problem: name + " está parado. Ábrelo desde la lista." };
  if (now.state == "failed") return { port: 0, token: "", base: base, problem: name + " se ha cerrado: " + now.problem };
  startProject(wanted[0]);
  return { port: 0, token: "", base: base, problem: "" };
}
