// pro-agent-server: pro-agent en un equipo siempre encendido, con varios proyectos. Pide una clave, enseña la
// lista y pone un pro-agent (tui/main.ts, con --hub) por proyecto. Aquí no hay agente ni plugins.
//
//   pro-agent-server [--port n] [--host dirección] [--domain nombre] [--projects carpeta] [--config ruta.conf] [carpeta…]
import { argument, argumentCount, exitProcess } from "estatic:process";
import process from "estatic:process";
import { spawnSync } from "estatic:child_process";
import { existsSync } from "estatic:fs";
import { parseInt } from "estatic:number";
import { serve } from "easy-ui/html";
import { hostProblem, serverKey } from "../web/access";
import { addProject, loadProjects } from "./projects";
import { route, setProgram, startAll } from "./children";
import { Portada, estilo } from "./pantalla";
import { setBase } from "./add";
import { serverApi } from "./api";

function fail(message: string): void {
  printError("pro-agent-server: " + message);
  exitProcess(1);
}

const usage: string = `uso: pro-agent-server [opciones] [carpeta…]     las carpetas se añaden a la lista
  --port n              en qué puerto (4747)
  --host dirección      dónde escucha (127.0.0.1)
  --domain nombre       el nombre con el que se llega desde fuera, por HTTPS
  --projects carpeta    dónde van los que se clonan o se crean (~/proyectos)
  --config ruta.conf    la configuración de todos los agentes
  --key                 enseña la clave para entrar y sale; --new-key la cambia y echa a todos`;

let port: number = 4747;
let host: string = "127.0.0.1";
let domain: string = "";
let base: string = (process.env["HOME"] ?? "") + "/proyectos";
let config: string = "";
let showKey: boolean = false;
let freshKey: boolean = false;
let folders: string[] = [];
for (let i = 1; i < argumentCount(); i++) {
  const arg: string = argument(i);
  const more: boolean = i + 1 < argumentCount();
  if (arg == "--port" && more) { i++; port = parseInt(argument(i)); }
  else if (arg == "--host" && more) { i++; host = argument(i); }
  else if (arg == "--domain" && more) { i++; domain = argument(i); }
  else if (arg == "--projects" && more) { i++; base = argument(i); }
  else if (arg == "--config" && more) { i++; config = argument(i); }
  else if (arg == "--key") showKey = true;
  else if (arg == "--new-key") { showKey = true; freshKey = true; }
  else if (arg.startsWith("-") == false) folders.push(arg);
  else { print(usage); exitProcess(arg == "--help" || arg == "-h" ? 0 : 2); }
}
const key: string = serverKey(freshKey);
if (key.length == 0) fail("no se puede guardar la clave en ~/.pro-agent/keys");
if (showKey) {
  print(key);
  if (freshKey) printError("Reinicia el servidor para que valga.");
  exitProcess(0);
}
if (domain.includes("/") || domain.includes(" ")) fail("--domain es solo el nombre, p. ej. agente.ejemplo.com");
const why: string = hostProblem(host);
if (why.length > 0) fail(why);

function shell(command: string, value: string): string {
  const r = spawnSync("/bin/sh", ["-c", command, "sh", value]);
  return r.status == 0 ? r.stdout.trim() : "";
}
// Rutas enteras: cada agente trabaja en su carpeta.
const program: string = shell("echo \"$(dirname \"$(readlink /proc/$PPID/exe 2>/dev/null || realpath \"$(command -v \"$1\")\")\")/pro-agent\"", argument(0));
if (existsSync(program) == false) fail("falta " + program);
if (config.length > 0) {
  const real: string = shell("realpath -e -- \"$1\"", config);
  if (real.length == 0) fail("no existe la configuración " + config);
  config = real;
}
base = shell("realpath -m -- \"$1\"", base);
if (base.length == 0) fail("no se entiende --projects");
setBase(base);
setProgram(program, config.length > 0 ? ["--config", config] : []);
loadProjects();
for (let i = 0; i < folders.length; i++) {
  const folder: string = "" + folders[i];
  const added = addProject(folder);
  if (added.isOk() == false) fail(added.error());
}
const url = serve(Portada, { port: port, host: host, hosts: domain.length > 0 ? [domain] : [], token: key, login: true, terminal: Portada, forward: route, title: "pro-agent", css: estilo, api: serverApi });
if (url.isOk() == false) fail(url.error());
startAll();
const address: string = domain.length > 0 ? "https://" + domain + "/" : url.value();
print("pro-agent está en " + address + "\nPor la web, o con pro-agent --connect " + address + "\nLa clave para entrar la enseña pro-agent-server --key. Quien la tenga puede ejecutar órdenes en este equipo.");
