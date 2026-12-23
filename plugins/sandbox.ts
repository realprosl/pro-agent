// La jaula de bash (bubblewrap, solo en Linux). Servicios:
//
//   hook:shell.wrap   mete la orden en la jaula, justo antes de ejecutarla
//   command:sandbox   /sandbox: cómo está; /sandbox off y on, para esta sesión
//   prompt:sandbox    le cuenta al modelo qué puede hacer dentro
//   start:sandbox     dice al empezar si hay jaula
//
// Opciones:
//   sandbox           auto (si no hay bubblewrap avisa y sigue sin jaula) o required (sin ella no hay bash)
//   sandbox_network   auto (solo lo que has aceptado o permite una regla), on u off
//   sandbox_read      rutas que además se ven, separadas por comas      sandbox_write   y en las que se puede escribir
//   sandbox_outside   órdenes que, si las aceptas o las permite una regla, van fuera: necesitan tus claves
//
// Qué hay dentro, en guard/jail.ts. Solo va bash: las demás herramientas ya no salen del proyecto.
import process from "estatic:process";
import { existsSync, mkdirSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { option, parseTranscript } from "../common";
import { line } from "../views";
import { realPath } from "../paths";
import { Command, Script, parseScript } from "../permissions/shell";
import { Jail, expand, inside, jailArgs, jailed } from "../guard/jail";

let required: boolean = false;
let network: string = "auto";
let readable: string[] = [];
let writable: string[] = [];
let outside: string[] = [];
let root: string = "";
let cwd: string = "";
let home: string = "";
let tmp: string = "";
let problem: string = "";      // por qué no hay jaula
let off: boolean = false;      // la ha quitado la persona en esta sesión

@dlexport("plugin_info") function info(): string { return "sandbox\nhook:shell.wrap,command:sandbox,prompt:sandbox,start:sandbox\ncommand:sandbox: la jaula en la que se ejecuta bash"; }

function run(program: string, args: string[]): string {
  const done = spawnSync(program, args);
  return done.status == 0 ? done.stdout.trim() : "";
}
function paths(text: string): string[] {
  return text.split(",").map((one: string): string => one.trim()).filter((one: string): boolean => one.length > 0).map((one: string): string => realPath(expand(one, home))).filter((one: string): boolean => one.length > 0);
}

// ¿Funciona de verdad? Puede estar instalado y que el sistema no deje (Ubuntu 24.04, algunos contenedores).
function probe(): string {
  if (spawnSync("/bin/sh", ["-c", "command -v bwrap"]).status != 0) return "falta bubblewrap (en Debian y Ubuntu, sudo apt install bubblewrap)";
  const tried = spawnSync("bwrap", ["--ro-bind", "/", "/", "--dev", "/dev", "--proc", "/proc", "--unshare-pid", "--unshare-net", "--", "/bin/sh", "-c", ":"]);
  return tried.status == 0 ? "" : "bubblewrap no funciona en este equipo: " + tried.stderr.trim().split("\n")[0];
}

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  const mode: string = option(options, "sandbox", "auto");
  if (mode != "auto" && mode != "required") return err<string>("sandbox es auto o required");
  required = mode == "required";
  network = option(options, "sandbox_network", "auto");
  if (["auto", "on", "off"].includes(network) == false) return err<string>("sandbox_network es auto, on u off");
  home = realPath(process.env["HOME"] ?? "/");
  root = realPath(option(options, "tool_root", "."));
  cwd = realPath(".");
  if (root.length == 0 || cwd.length == 0 || home.length == 0) return err<string>("tool_root no existe");
  readable = paths(option(options, "sandbox_read", ""));
  writable = paths(option(options, "sandbox_write", ""));
  // Desde otra carpeta: es donde se ejecutan las órdenes.
  if (inside(cwd, root) == false) writable.push(cwd);
  outside = option(options, "sandbox_outside", "git push,git pull,git fetch,gh").split(",").map((one: string): string => one.trim()).filter((one: string): boolean => one.length > 0);
  problem = probe();
  return ok("");
}

// El /tmp de dentro, el mismo toda la sesión: lo que una orden deja ahí lo encuentra la siguiente.
function ownTmp(): string {
  if (tmp.length == 0 || existsSync(tmp) == false) tmp = run("mktemp", ["-d", "/tmp/pro-agent-XXXXXX"]);
  return tmp;
}

// El proyecto puede ser una parte de un repositorio, o una copia de trabajo (worktree) de otro.
interface Git { readable: string[]; writable: string[]; pinned: string[]; frozen: string[]; }
function gitFolders(): Git {
  const git: Git = { readable: [], writable: [], pinned: [], frozen: [] };
  const top: string = realPath(run("git", ["-C", root, "rev-parse", "--show-toplevel"]));
  const common: string = realPath(run("git", ["-C", root, "rev-parse", "--path-format=absolute", "--git-common-dir"]));
  if (top.length > 0 && inside(top, root) == false && inside(home, top) == false) git.readable.push(top);
  if (common.length == 0) return git;
  if (inside(common, root)) git.pinned.push(common);
  else if (common.includes("/.git")) git.writable.push(common);
  // Lo que git ejecuta: en modo automático no se toca. Si no hay carpeta de ganchos, no se puede crear dentro.
  if (existsSync(common + "/hooks") == false) mkdirSync(common + "/hooks", { recursive: true });
  git.frozen.push(common + "/hooks");
  git.frozen.push(common + "/config");
  // En una copia de trabajo, .git es un fichero que dice dónde está el repositorio.
  if (inside(common, root) == false) git.frozen.push(root + "/.git");
  return git;
}

function goesOutside(command: string): boolean {
  const script: Script = parseScript(command);
  if (script.complex || script.commands.length == 0) return false;
  const named = (words: string[]): boolean => outside.some((one: string): boolean => { const wanted: string[] = one.split(" "); return words.slice(0, wanted.length).join(" ") == wanted.join(" "); });
  return script.commands.some((c: Command): boolean => named(c.words)) && script.commands.every((c: Command): boolean => named(c.words) || c.words[0] == "cd");
}

function wrap(how: string, command: string): string {
  if (off) return "pass";
  if (problem.length > 0) return required ? "deny\nno hay jaula (" + problem + ") y la configuración la exige" : "pass";
  const chosen: boolean = how == "approved" || how == "allow";
  if (chosen && goesOutside(command)) return "pass";
  if (ownTmp().length == 0) return "deny\nno se puede preparar la jaula: falla mktemp";
  const git: Git = gitFolders();
  // Lo que has aceptado puede cambiar la configuración de git; lo automático, no.
  const frozen: string[] = chosen ? [] : [...git.frozen, ...[".husky", ".githooks", ".envrc"].map((name: string): string => root + "/" + name)];
  const jail: Jail = { root: root, cwd: cwd, home: home, tmp: tmp, path: process.env["PATH"] ?? "", readable: [...readable, ...git.readable], writable: [...writable, ...git.writable], pinned: git.pinned, frozen: frozen, network: network == "on" || (network == "auto" && chosen) };
  return "replace\n" + jailed(jailArgs(jail, (path: string): boolean => existsSync(path)), command);
}

function state(): string {
  if (off) return "sin jaula en esta sesión: bash tiene todos tus permisos (/sandbox on la vuelve a poner)";
  if (problem.length > 0) return required ? "bash no se puede usar: " + problem : "sin jaula, bash tiene todos tus permisos: " + problem;
  return "bash va en una jaula: solo escribe en el proyecto y no ve tu carpeta personal" + (network == "on" ? "" : network == "off" ? ", sin red" : "; con red, solo lo que aceptes");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "start:sandbox") return ok(state());
  if (service == "prompt:sandbox") {
    if (off || problem.length > 0) return ok("");
    return ok("Las órdenes de bash van en una jaula: solo pueden escribir en el proyecto y en /tmp, y no ven la carpeta personal salvo las herramientas."
      + (network == "on" ? "" : network == "off" ? " No hay red." : " Solo hay red en las que apruebe la persona o permita una regla.") + " Si algo falla por eso, dilo; no intentes rodearlo.");
  }
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const values: string[] = parsed.value().contents;
  if (service == "command:sandbox") {
    const asked: string = values[0].trim();
    if (asked != "" && asked != "on" && asked != "off") return err<string>("uso: /sandbox · /sandbox off · /sandbox on");
    if (asked == "on") problem = probe();
    if (asked.length > 0) off = asked == "off";
    const more: string = [["Además se ve", readable.join(", ")], ["Además se escribe en", writable.join(", ")], ["Si las aceptas, van fuera", outside.join(", ")]].filter((row: string[]): boolean => row[1].length > 0).map((row: string[]): string => "\n  " + row[0] + ": " + row[1]).join("");
    return ok("done\n" + state() + more);
  }
  if (service == "hook:shell.wrap") {
    if (values.length < 4) return err<string>("faltan datos");
    return ok(values[0] == "bash" ? wrap(values[2], values[3]) : "pass");
  }
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  return ok(payload.split("\n").map((text: string): string => text.startsWith("  ") ? line("dim", text.trim()) : line("plain", text)).join(""));
}
