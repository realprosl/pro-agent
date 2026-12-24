// Un proceso cada vez (curl o bash), sin bloquear la interfaz y cancelable.
// Se lanza en su propio grupo (setsid) para poder matar también a sus hijos.
import child_process, { spawnSync } from "estatic:child_process";

let generation: number = 0;
let running: boolean = false;
let pid: string = "";
let errorText: string = "";
let deadline: number = 0;
let expired: boolean = false;
let output: (chunk: string) => void = (chunk: string): void => {};
let finished: (code: number, errors: string, timedOut: boolean) => void = (code: number, errors: string, timedOut: boolean): void => {};
let exitCode: number = 0;
// Quien quiere ver lo que llega por stderr, línea a línea. Las que recoge (true) no cuentan
// como errores.
let watching: boolean = false;
let watcher: (line: string) => boolean = (line: string): boolean => false;
export function watchErrors(onLine: (line: string) => boolean): void { watching = true; watcher = onLine; }
// Con su propio grupo se puede matar a un proceso con sus hijos. En modo -p se quedan en
// el del agente, para que ctrl+c (o quien lo lanzó) los pare también a ellos.
let ownGroup: boolean = true;
export function shareGroup(): void { ownGroup = false; }

function signal(target: string): void {
  if (target.length == 0) return;
  spawnSync("/bin/sh", ["-c", ownGroup ? "kill -KILL -$1 2>/dev/null || kill -KILL $1 2>/dev/null" : "pkill -KILL -P $1 2>/dev/null; kill -KILL $1 2>/dev/null", "sh", target]);
}

function complete(mine: number): void {
  if (mine != generation || running == false) return;
  running = false;
  const done = finished;
  done(exitCode, errorText, expired);
}

export function runProcess(program: string, args: string[], input: string, seconds: number,
    onOutput: (chunk: string) => void, onDone: (code: number, errors: string, timedOut: boolean) => void): void {
  generation = generation + 1;
  const mine: number = generation;
  running = true;
  pid = "";
  errorText = "";
  exitCode = -1;
  expired = false;
  watching = false;
  deadline = Date.now() + seconds * 1000;
  output = onOutput;
  finished = onDone;
  const argv: string[] = ["-c", "echo $$ >&2; if " + (ownGroup ? "" : "false && ") + "command -v setsid >/dev/null 2>&1; then exec setsid \"$@\"; fi; exec \"$@\"", "sh", program];
  for (const arg of args) argv.push(arg);
  const child = child_process.spawn("/bin/sh", argv);
  child.stdout.on("data", (chunk: string) => {
    if (mine != generation || running == false) return;
    const sink = output;
    sink(chunk);
  });
  child.stderr.on("data", (chunk: string) => {
    // La primera línea es el pid. Si ya se canceló, se mata al llegar.
    if (mine != generation || running == false) {
      if (chunk.indexOf("\n") > 0) signal(chunk.substring(0, chunk.indexOf("\n")));
      return;
    }
    if (errorText.length < 4000) errorText = errorText + chunk;
    if (pid.length == 0 && errorText.indexOf("\n") >= 0) {
      pid = errorText.substring(0, errorText.indexOf("\n"));
      errorText = errorText.substring(errorText.indexOf("\n") + 1);
    }
    if (watching && pid.length > 0) {
      const lines: string[] = errorText.split("\n");
      const partial: string = lines[lines.length - 1];
      const sink = watcher;
      errorText = lines.slice(0, -1).filter((line: string): boolean => sink(line) == false).map((line: string): string => line + "\n").join("") + partial;
    }
  });
  child.on("exit", (code: number) => {
    if (mine != generation) return;
    exitCode = code;
    // Un hijo en segundo plano puede dejar las tuberías abiertas: no se espera.
    setTimeout(() => { complete(mine); }, 300);
  });
  child.on("close", (code: number) => {
    if (mine != generation) return;
    exitCode = code;
    complete(mine);
  });
  child.stdin.write(input);
  child.stdin.end();
}

export function cancelProcess(): void {
  if (running == false) return;
  running = false;
  signal(pid);
}

// Llamar periódicamente: corta lo que supere su plazo.
export function checkDeadline(): void {
  if (running && expired == false && Date.now() > deadline) {
    expired = true;
    signal(pid);
  }
}
