// Skills (agentskills.io): instrucciones que el modelo carga cuando le hacen falta.
//
//   prompt:skills   la lista (nombre y descripción) para el prompt del sistema
//   tool:skill      JSON {"name", "file"?, "offset"?} -> las instrucciones, o un fichero suyo
//   start:skills    cuáles hay, para la pantalla de inicio
//   command:skill   /skill: ver, instalar, quitar y usar
//   complete:skills los nombres detrás de /skill
//
// El formato está en skills/format.ts, las carpetas en skills/store.ts y la
// instalación en skills/install.ts.
import { readFileSync, rmSync, statSync } from "estatic:fs";
import JSON from "estatic:json";
import { jsonEscape } from "estatic:json";
import { option, page, parseTranscript, record } from "../common";
import { line, field } from "../views";
import { realPath, resolveInside } from "../paths";
import { Skill, summary } from "../skills/format";
import { Found, scan, setProject, home } from "../skills/store";
import { Request, parseRequest, cloneCommand, words } from "../sources";
import { installFrom, removeSkill, resources } from "../skills/install";

class Args { name: string; file: string | undefined; offset: number | undefined;
  constructor() { this.name = ""; this.file = undefined; this.offset = undefined; } }

const maxCatalog: number = 16000;
const maxFile: number = 4194304;
let cloned: string = "";   // la copia del repositorio mientras se instala

@dlexport("plugin_info") function info(): string { return "skills\nprompt:skills,tool:skill,command:skill,start:skills,complete:skills\ncommand:skill: instala, enseña y quita skills\ntool:skill: carga las instrucciones de una skill"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  const root: string = realPath(option(options, "tool_root", "."));
  if (root.length == 0) return err<string>("tool_root no existe");
  setProject(root);
  return ok("");
}

// Las que puede elegir el modelo.
function offered(): Skill[] { return scan().skills.filter((s: Skill): boolean => s.manual == false); }

// Sin skills no hay herramienta: el modelo no debe intentar cargar ninguna.
@dlexport("plugin_schema") function schema(): string {
  const names: string[] = scan().skills.map((s: Skill): string => "\"" + jsonEscape(s.name) + "\"");
  if (names.length == 0) return "";
  return "{\"name\":\"skill\",\"description\":\"Carga las instrucciones de una skill. Con file lee uno de sus ficheros (ruta relativa a su carpeta).\",\"parameters\":{\"type\":\"object\",\"properties\":{\"name\":{\"type\":\"string\",\"enum\":[" + names.join(",") + "]},\"file\":{\"type\":\"string\"},\"offset\":{\"type\":\"integer\",\"description\":\"línea inicial, desde 1\"}},\"required\":[\"name\"]}}";
}

function catalog(): string {
  const skills: Skill[] = offered();
  if (skills.length == 0) return "";
  let out: string = "Skills: instrucciones especializadas. Si una tarea encaja con la descripción de una, cárgala con la herramienta skill antes de empezar.";
  for (const skill of skills) {
    // Con muchas, las últimas van solo con el nombre para no llenar el contexto.
    out = out + "\n- " + skill.name + (out.length < maxCatalog ? ": " + skill.description.substring(0, 1024) : "");
  }
  return out;
}

function load(payload: string): Result<string> {
  const parsed = JSON.parse<Args>(payload);
  if (parsed.isOk() == false) return err<string>("argumentos no válidos (hace falta name)");
  const args: Args = parsed.value();
  const offset: number = args.offset === undefined ? 1 : args.offset;
  for (const skill of scan().skills) {
    if (skill.name != args.name) continue;
    const folder: string = realPath(skill.folder);
    const file: string = args.file ?? "";
    if (file.length > 0) {
      const inside = resolveInside(folder, file);
      if (inside.isOk() == false) return err<string>(inside.error());
      const size = statSync(inside.value());
      if (size.isOk() == false || size.value().isDirectory()) return err<string>("no es un fichero de la skill: " + file);
      if (size.value().size > maxFile) return err<string>("fichero demasiado grande (usa bash): " + file);
      const data = readFileSync(inside.value());
      if (data.isOk() == false) return err<string>("no se puede leer: " + file);
      return ok("done\n" + page(data.value(), offset, 0));
    }
    const files: string[] = resources(folder);
    let about: string = "[skill " + skill.name + " en " + folder + "; sus rutas son relativas a esa carpeta]";
    if (files.length > 0) about = about + "\n[ficheros (léelos con file si hacen falta): " + files.slice(0, 50).join(", ") + (files.length > 50 ? "… y " + numberToString(files.length - 50) + " más" : "") + "]";
    return ok("done\n" + page(about + "\n\n" + skill.body, offset, 0));
  }
  return err<string>("no hay ninguna skill " + args.name);
}

function list(): string {
  const found: Found = scan();
  const out: string[] = found.skills.map((s: Skill): string => s.name + " (" + s.origin + (s.manual ? ", solo a mano" : "") + ")\n  " + summary(s.description));
  if (out.length == 0) out.push("No hay skills.");
  for (const problem of found.problems) out.push("· " + problem);
  out.push("· /skill <nombre> [petición] · /skill install <usuario/repo | url | carpeta> [nombre | *] [--project] · /skill remove <nombre>");
  return out.join("\n");
}

function forget(): void {
  if (cloned.length > 0) rmSync(cloned, { recursive: true });
  cloned = "";
}

function install(text: string, result: string): Result<string> {
  const parsed = parseRequest(text, "uso: /skill install <usuario/repo | url | carpeta> [nombre | *] [--project]");
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const request: Request = parsed.value();
  if (request.local) {
    const local = installFrom(request.path, request);
    return local.isOk() ? ok("done\n" + local.value()) : err<string>(local.error());
  }
  if (result.length == 0) {
    cloned = home() + "/.pro-agent/tmp/skill-" + numberToString(Date.now());
    return ok("exec\n120\n" + cloneCommand(request, cloned));
  }
  const eol: number = result.indexOf("\n");
  if (result.substring(0, eol) != "0") { forget(); return err<string>("no se ha podido descargar " + request.url + "\n" + result.substring(eol + 1).trim()); }
  const done = installFrom(cloned, request);
  forget();
  return done.isOk() ? ok("done\n" + done.value()) : err<string>(done.error());
}

function command(payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const text: string = parsed.value().contents[0].trim();
  const result: string = parsed.value().contents.length > 1 ? parsed.value().contents[1] : "";
  const parts: string[] = words(text);
  if (parts.length == 0) return ok("done\n" + list());
  const rest: string = text.substring(parts[0].length).trim();
  if (parts[0] == "install") return install(rest, result);
  if (parts[0] == "remove") {
    const gone = removeSkill(rest);
    return gone.isOk() ? ok("done\n" + gone.value()) : err<string>(gone.error());
  }
  for (const skill of scan().skills) {
    if (skill.name == parts[0]) return ok("send\nUsa la skill " + skill.name + (rest.length > 0 ? ": " + rest : "."));
  }
  return err<string>("no hay ninguna skill " + parts[0] + " (/skill las enseña)");
}

function completed(typed: string): string {
  if (typed.startsWith("/skill ") == false) return "";
  const removing: boolean = typed.startsWith("/skill remove ");
  const order: string = removing ? "/skill remove " : "/skill ";
  const rows: string[][] = scan().skills.map((s: Skill): string[] => [s.name, summary(s.description)]);
  if (removing == false) { rows.push(["install", "descarga una: usuario/repo, url o carpeta"]); rows.push(["remove", "quita una"]); }
  return rows.filter((row: string[]): boolean => (order + row[0]).startsWith(typed))
    .map((row: string[]): string => record(removing ? "run" : "option", row[0] + "\n" + order + row[0] + (removing ? "" : " ") + "\n" + row[1].replaceAll("\n", " "))).join("");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "prompt:skills") return ok(catalog());
  if (service == "start:skills") {
    const names: string[] = scan().skills.map((s: Skill): string => s.name);
    return ok(names.length == 0 ? "skills: ninguna (/skill install usuario/repo)" : "skills: " + names.join(", "));
  }
  if (service == "tool:skill") return load(payload);
  if (service == "command:skill") return command(payload);
  if (service == "complete:skills") {
    const parsed = parseTranscript(payload);
    return parsed.isOk() ? ok(completed(parsed.value().contents[0])) : err<string>(parsed.error());
  }
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  if (service == "tool:skill") {
    const name: string = field(payload, "name");
    const file: string = field(payload, "file");
    const from: string = field(payload, "offset");
    if (name.length == 0) return ok("");
    return ok(line("title", "skill " + name + (file.length > 0 ? " · " + file : "") + (from.length > 0 ? " desde la línea " + from : "")));
  }
  // Las respuestas de /skill: nombres destacados y lo sangrado, secundario.
  let out: string = "";
  for (const text of payload.split("\n")) {
    if (text.startsWith("  ")) out = out + line("dim", text.trim());
    else out = out + line(text.startsWith("· ") ? "plain" : "title", text);
  }
  return ok(out);
}
