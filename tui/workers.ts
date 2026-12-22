// Procesos en segundo plano de los plugins. Cada uno va en su propio grupo y tiene la
// entrada conectada al agente: si el agente desaparece, aunque lo maten, se cierra y el
// grupo entero muere. Así no queda nadie grabando ni con el botón cogido.
import child_process from "estatic:child_process";
import { hiddenVariables } from "./registry";

interface Worker { name: string; id: number; input: ProcessWritable; }

const wrapper: string = "{ \"$@\" </dev/null; kill -KILL 0; } & cat >/dev/null; kill -KILL 0";

let workers: Worker[] = [];
let nextId: number = 0;

export function workerNames(): string[] { return workers.map((w: Worker): string => w.name); }

function alive(id: number): boolean { return workers.some((w: Worker): boolean => w.id == id); }

// `secrets`: si ve las claves. Un servicio worker: es código del plugin, que ya las ve en el
// agente; una orden de shell, no.
export function startWorker(name: string, argv: string[], secrets: boolean, onEvent: (name: string, event: string) => void): void {
  stopWorker(name);
  nextId = nextId + 1;
  const id: number = nextId;
  const args: string[] = ["/bin/sh", "-c", wrapper, "sh", "env"];
  if (secrets == false) { for (const hidden of hiddenVariables()) { args.push("-u"); args.push(hidden); } }
  for (const part of argv) args.push(part);
  const child = child_process.spawn("setsid", args);
  workers.push({ name: name, id: id, input: child.stdin });
  watch(child, name, id, onEvent);
}

// Lo que va llegando de cada proceso, por su número.
let buffers: Map<number, string> = new Map<number, string>();
// El runtime destruye un proceso que nadie guarda, y entonces "close" no llega.
let children: Map<number, ChildProcess> = new Map<number, ChildProcess>();
let errors: Map<number, string> = new Map<number, string>();

function watch(child: ChildProcess, name: string, id: number, onEvent: (name: string, event: string) => void): void {
  children.set(id, child);
  buffers.set(id, "");
  errors.set(id, "");
  child.stdout.on("data", (chunk: string) => {
    if (alive(id) == false) return;
    const lines: string[] = ((buffers.get(id) ?? "") + chunk).split("\n");
    buffers.set(id, lines[lines.length - 1]);
    for (const text of lines.slice(0, -1)) { if (alive(id)) onEvent(name, "line\n" + text); }
  });
  child.stderr.on("data", (chunk: string) => {
    const before: string = errors.get(id) ?? "";
    if (before.length < 2000) errors.set(id, before + chunk);
  });
  child.on("close", (code: number) => {
    const why: string = errors.get(id) ?? "";
    children.delete(id);
    buffers.delete(id);
    errors.delete(id);
    if (alive(id) == false) return;
    workers = workers.filter((w: Worker): boolean => w.id != id);
    onEvent(name, "exit\n" + why);
  });
}

export function stopWorker(name: string): void {
  const found: Worker[] = workers.filter((w: Worker): boolean => w.name == name);
  workers = workers.filter((w: Worker): boolean => w.name != name);
  for (const worker of found) { let input: ProcessWritable = worker.input; input.end(); }
}

export function stopWorkers(): void { for (const name of workerNames()) stopWorker(name); }
