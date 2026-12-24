// Los proyectos del servidor: ~/.pro-agent/projects, uno por línea, "<nombre>\t<carpeta>\t<on si hay
// que arrancarlo con el servidor>". Quitar uno de la lista no toca su carpeta.
import process from "estatic:process";
import { spawnSync } from "estatic:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from "estatic:fs";
import { basename } from "estatic:path";
import { signal } from "easy-ui/ui";

export interface Project { name: string; path: string; on: boolean; }
const none: Project[] = [];
export const projects = signal<Project[]>(none);

function home(): string { return process.env["HOME"] ?? ""; }
function file(): string { return home() + "/.pro-agent/projects"; }

export function loadProjects(): void {
  if (existsSync(file()) == false) return;
  const text = readFileSync(file());
  if (text.isOk() == false) return;
  projects.set(text.value().split("\n").map((row: string): string[] => row.split("\t")).filter((parts: string[]): boolean => parts.length == 3)
    .map((parts: string[]): Project => ({ name: parts[0], path: parts[1], on: parts[2] == "on" })));
}

function save(all: Project[]): boolean {
  projects.set(all);
  mkdirSync(home() + "/.pro-agent", { recursive: true });
  const fresh: string = file() + ".new";
  return writeFileSync(fresh, all.map((p: Project): string => p.name + "\t" + p.path + "\t" + (p.on ? "on" : "off") + "\n").join("")).isOk() && renameSync(fresh, file()).isOk();
}

export function findProject(name: string): Project | undefined {
  for (const one of projects.peek()) { if (one.name == name) return one; }
  return undefined;
}

export function rememberOn(name: string, on: boolean): void {
  if (projects.peek().some((p: Project): boolean => p.name == name && p.on != on) == false) return;
  save(projects.peek().map((p: Project): Project => p.name == name ? { name: p.name, path: p.path, on: on } : p));
}

export function forgetProject(name: string): void { save(projects.peek().filter((p: Project): boolean => p.name != name)); }

// Va en la dirección: minúsculas, cifras y guiones.
function nameFor(path: string): string {
  const plain: string = basename(path).toLowerCase().split("").map((c: string): string => (c >= "a" && c <= "z") || (c >= "0" && c <= "9") || c == "_" ? c : "-").join("");
  const base: string = plain.split("").every((c: string): boolean => c == "-") ? "proyecto" : plain;
  let name: string = base;
  for (let i = 2; findProject(name) !== undefined; i++) name = base + "-" + numberToString(i);
  return name;
}

/** Añade una carpeta que ya existe. Devuelve su nombre; si ya estaba, el que tenía. */
export function addProject(path: string): Result<string, string> {
  const real = spawnSync("realpath", ["-e", "--", path]);
  const folder: string = real.stdout.endsWith("\n") ? real.stdout.slice(0, -1) : real.stdout;
  if (real.status != 0 || folder.length == 0) return err<string>("no existe " + path);
  const about = statSync(folder);
  if (about.isOk() == false || about.value().isDirectory() == false) return err<string>(path + " no es una carpeta");
  if (folder.includes("\t") || folder.includes("\n")) return err<string>("esa carpeta lleva un tabulador o un salto de línea en el nombre");
  for (const one of projects.peek()) { if (one.path == folder) return ok(one.name); }
  const name: string = nameFor(folder);
  if (save([...projects.peek(), { name: name, path: folder, on: false }]) == false) return err<string>("no se puede escribir en " + file());
  return ok(name);
}

/** Lo que se ha escrito para añadir: una carpeta, un repositorio que clonar o el nombre de una carpeta nueva. */
export interface Wanted { kind: string; source: string; path: string; }
export function readWanted(text: string, base: string): Result<Wanted, string> {
  const typed: string = text.trim();
  if (typed.length == 0) return err<Wanted>("escribe una carpeta, un repositorio o un nombre");
  if (typed.startsWith("/")) return ok<Wanted>({ kind: "folder", source: "", path: typed });
  if (typed == "~" || typed.startsWith("~/")) return ok<Wanted>({ kind: "folder", source: "", path: home() + typed.substring(1) });
  if (typed.includes(" ") || typed.startsWith("-") || typed.startsWith(".")) return err<Wanted>("no se entiende «" + typed + "»: una carpeta (/ruta o ~/ruta), usuario/repo, una dirección de git o un nombre");
  const parts: string[] = typed.split("/");
  const remote: boolean = typed.startsWith("https://") || typed.startsWith("ssh://") || typed.startsWith("git@");
  if (remote == false && (typed.includes(":") || parts.length > 2)) return err<Wanted>("un repositorio empieza por https://, ssh:// o git@, o es usuario/repo");
  let last: string = parts[parts.length - 1];
  if (last.endsWith(".git")) last = last.slice(0, -4);
  if (last.length == 0 || last == "." || last == ".." || last.includes(":")) return err<Wanted>("no se sabe cómo llamar a «" + typed + "»");
  const path: string = base + "/" + last;
  if (existsSync(path)) return err<Wanted>(path + " ya existe: para usarla, escribe su ruta");
  if (remote) return ok<Wanted>({ kind: "clone", source: typed, path: path });
  if (parts.length == 2) return ok<Wanted>({ kind: "clone", source: "https://github.com/" + typed, path: path });
  return ok<Wanted>({ kind: "new", source: "", path: path });
}
