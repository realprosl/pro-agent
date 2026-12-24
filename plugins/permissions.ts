// Permisos por orden. Decide antes de cada herramienta (gancho tool.check) con reglas
// allow, ask y deny; gana la más estricta. Servicios:
//
//   hook:tool.check       ver tui/hooks.ts
//   permission:suggest    registros tool y args -> las reglas que lo permitirían, una por línea
//   permission:remember   registros scope (session | project) y rules -> las guarda
//   command:permissions   /permissions: verlas, añadirlas y quitarlas, y el modo
//   start:permissions     dice el modo al empezar
//
// Dos modos (option permission_mode, o /permissions auto | ask para este proyecto): ask pregunta por todo lo
// que no permita una regla; auto, solo por lo delicado (permissions/risk.ts).
//
// Las reglas salen de la configuración (allow, ask, deny), de ~/.pro-agent/permissions (las
// guardadas para este proyecto) y de lo que se conteste en la sesión. Nunca de la carpeta
// de trabajo: un repositorio no puede darse permisos.
import process from "estatic:process";
import { readFileSync, writeFileSync, mkdirSync } from "estatic:fs";
import { jsonEscape } from "estatic:json";
import { option, record, parseTranscript } from "../common";
import { line, field } from "../views";
import { realPath, resolveInside } from "../paths";
import { Command, Script, parseScript } from "../permissions/shell";
import { Rule, parseRule, ruleText, pathMatches, isAllowed, firstMatch, unclear, dangerousRemoval, ruleFor } from "../permissions/rules";
import { riskOf, sensitivePart } from "../permissions/risk";
import { siteMatches, siteOf } from "../search/address";

let root: string = ".";
let fixed: Rule[] = [];
let session: Rule[] = [];
let project: Rule[] = [];
let mode: string = "ask";
let projectMode: string = "";       // el elegido para este proyecto; "" si ninguno
function automatic(): boolean { return (projectMode.length > 0 ? projectMode : mode) == "auto"; }

@dlexport("plugin_info") function info(): string { return "permissions\nhook:tool.check,permission:suggest,permission:remember,command:permissions,start:permissions\ncommand:permissions: cuándo se pregunta, y reglas de permisos"; }

function home(): string { return process.env["HOME"] ?? ""; }
function rulesFolder(): string { return home() + "/.pro-agent/permissions"; }
function rulesFile(): string { return rulesFolder() + "/" + root.replaceAll("/", "_") + ".rules"; }

// "allow bash(ls:*)"
function readLine(text: string, origin: string): Result<Rule, string> {
  const space: number = text.indexOf(" ");
  const kind: string = space < 0 ? "" : text.substring(0, space);
  if (kind != "allow" && kind != "ask" && kind != "deny") return err<Rule>("una regla empieza por allow, ask o deny: " + text);
  return parseRule(kind, text.substring(space + 1).trim(), origin);
}

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  root = realPath(option(options, "tool_root", "."));
  if (root.length == 0) return err<string>("tool_root no existe");
  mode = option(options, "permission_mode", "ask");
  if (mode != "ask" && mode != "auto") return err<string>("permission_mode es ask o auto");
  projectMode = "";
  fixed = [];
  project = [];
  for (const text of options.split("\n")) {
    if (text.startsWith("allow=") == false && text.startsWith("ask=") == false && text.startsWith("deny=") == false) continue;
    const rule = readLine(text.replace("=", " "), "configuración");
    if (rule.isOk() == false) return err<string>(rule.error());
    fixed.push(rule.value());
  }
  const saved = readFileSync(rulesFile());
  if (saved.isOk()) {
    for (const text of saved.value().split("\n")) {
      if (text.trim().length == 0) continue;
      if (text.startsWith("mode ")) { projectMode = text.substring(5).trim() == "auto" ? "auto" : "ask"; continue; }
      const rule = readLine(text.trim(), "proyecto");
      if (rule.isOk() == false) return err<string>(rulesFile() + ": " + rule.error());
      project.push(rule.value());
    }
  }
  return ok("");
}

function rules(): Rule[] { return [...fixed, ...project, ...session]; }

function saveProject(): boolean {
  mkdirSync(rulesFolder(), { recursive: true });
  return writeFileSync(rulesFile(), (projectMode.length > 0 ? "mode " + projectMode + "\n" : "") + project.map((r: Rule): string => r.kind + " " + ruleText(r) + "\n").join("")).isOk();
}

function checkBash(args: string): string {
  const command: string = field(args, "command");
  const all: Rule[] = rules();
  const script: Script = parseScript(command);
  const denied: string = firstMatch("deny", script, all);
  if (denied.length > 0) return "deny\nlo prohíbe la regla deny " + denied;
  const target: string = dangerousRemoval(script, root, home());
  if (target.length > 0) return "ask\nborra " + target + " con todo lo que tiene dentro";
  if (unclear(script) && all.some((r: Rule): boolean => r.kind == "deny" && r.tool == "bash")) return "ask\nno se puede comprobar si incumple tus reglas deny";
  const asked: string = firstMatch("ask", script, all);
  if (asked.length > 0) return "ask\nlo pide la regla ask " + asked;
  if (all.some((r: Rule): boolean => r.kind == "allow" && r.tool == "bash" && r.pattern.length == 0)) return "allow";
  const known: boolean = script.complex == false && script.commands.length > 0 && script.commands.every((c: Command): boolean => isAllowed(c, all));
  if (known) return "allow";
  if (automatic() == false) return "pass";
  const risk: string = riskOf(command, root, home());
  return risk.length == 0 ? "auto" : "pass\n" + risk;
}

// grep también lee ficheros: lo prohibido a read se excluye de la búsqueda. Los
// argumentos se escriben de nuevo con los campos conocidos, para que no se pueda colar otro.
function limitGrep(args: string, hidden: string[]): string {
  const parts: string[] = ["\"exclude\":\"" + jsonEscape(hidden.join("\n")) + "\""];
  for (const name of ["pattern", "path", "include"]) {
    const value: string = field(args, name);
    if (value.length > 0) parts.push("\"" + name + "\":\"" + jsonEscape(value) + "\"");
  }
  for (const name of ["ignore_case", "files_only"]) { if (field(args, name) == "true") parts.push("\"" + name + "\":true"); }
  const context: string = field(args, "context");
  if (context.length > 0) parts.push("\"context\":" + context);
  return "{" + parts.join(",") + "}";
}

function checkPath(tool: string, args: string): string {
  const wanted: string = field(args, "path");
  let path: string = wanted;
  const resolved = resolveInside(root, wanted.length == 0 ? "." : wanted);
  if (resolved.isOk()) path = resolved.value() == root ? "" : resolved.value().substring(root.length + 1);
  // Para lo prohibido, grep cuenta como read.
  const reads: boolean = tool == "grep";
  let verdict: string = "pass";
  const hidden: string[] = [];
  for (const rule of rules()) {
    const mine: boolean = rule.tool == tool || (reads && rule.kind == "deny" && rule.tool == "read");
    if (mine == false) continue;
    if (reads && rule.tool == "read" && rule.pattern.length > 0) hidden.push(rule.pattern);
    if (pathMatches(rule.pattern, path) == false) continue;
    if (rule.kind == "deny") return "deny\nlo prohíbe la regla deny " + ruleText(rule);
    if (rule.kind == "ask") verdict = "ask\nlo pide la regla ask " + ruleText(rule);
    else if (verdict == "pass") verdict = "allow";
  }
  // Lo que hay en .git se ejecuta o cambia lo que hacen otras órdenes: se pregunta siempre.
  if ((tool == "write" || tool == "edit") && (path == ".git" || path.startsWith(".git/") || path.includes("/.git/"))) return "ask\ncambia ficheros internos de git";
  if (hidden.length > 0) return "replace\n" + limitGrep(args, hidden);
  if (verdict == "pass" && automatic() && (tool == "write" || tool == "edit")) {
    const part: string = sensitivePart(path);
    return part.length == 0 ? "auto" : "pass\ncambia " + part;
  }
  return verdict;
}

// web_fetch(example.com): ese sitio y los que cuelgan de él. Cuándo se pregunta sin reglas lo dice tool_web.
function checkSite(args: string): string {
  const site: string = siteOf(field(args, "url"));
  let verdict: string = "pass";
  for (const rule of rules()) {
    if (rule.tool != "web_fetch") continue;
    // Si no está claro qué sitio es, lo prohibido y lo que se pregunta mandan.
    if (siteMatches(rule.pattern, site) == false && (site.length > 0 || rule.kind == "allow")) continue;
    if (rule.kind == "deny") return "deny\nlo prohíbe la regla deny " + ruleText(rule);
    if (rule.kind == "ask") verdict = "ask\nlo pide la regla ask " + ruleText(rule);
    else if (verdict == "pass") verdict = "allow";
  }
  return verdict;
}

function check(tool: string, args: string): string { return tool == "bash" ? checkBash(args) : tool == "web_fetch" ? checkSite(args) : checkPath(tool, args); }

function suggest(tool: string, args: string): string {
  // Contra una regla ask o un aviso de peligro no vale recordar nada.
  if (check(tool, args).startsWith("pass") == false) return "";
  if (tool == "web_fetch") {
    const site: string = siteOf(field(args, "url"));
    return site.length == 0 ? "" : "web_fetch(" + (site.startsWith("www.") ? site.substring(4) : site) + ")";
  }
  if (tool != "bash") return tool;
  const script: Script = parseScript(field(args, "command"));
  if (script.complex) return "";
  const all: Rule[] = rules();
  const out: string[] = [];
  for (const command of script.commands) {
    if (isAllowed(command, all)) continue;
    const text: string = ruleFor(command.words);
    if (text.length == 0) return "";
    if (out.includes(text) == false) out.push(text);
  }
  return out.join("\n");
}

function remember(scope: string, text: string): Result<string> {
  for (const one of text.split("\n")) {
    const rule = parseRule("allow", one, scope == "project" ? "proyecto" : "sesión");
    if (rule.isOk() == false) return err<string>(rule.error());
    if (scope == "project") project.push(rule.value()); else session.push(rule.value());
  }
  if (scope == "project" && saveProject() == false) return err<string>("no se puede guardar en " + rulesFolder());
  return ok("");
}

function command(text: string): Result<string> {
  if (text.length == 0) {
    const all: string[] = rules().map((r: Rule): string => r.kind + " " + ruleText(r) + "\n  " + r.origin);
    all.push(automatic() ? "Modo auto: solo se pregunta por lo delicado (red, borrar, instalar, fuera del proyecto…)." : "Modo ask: se pregunta antes de cada orden y cada cambio que no permita una regla.");
    all.push("· /permissions auto|ask · /permissions allow|ask|deny <regla> · /permissions remove <regla>");
    return ok("done\n" + all.join("\n"));
  }
  if (text == "auto" || text == "ask") {
    projectMode = text;
    if (saveProject() == false) return err<string>("no se puede guardar en " + rulesFolder());
    return ok("done\n" + (text == "auto" ? "En este proyecto solo se pregunta por lo delicado." : "En este proyecto se pregunta por todo lo que no permita una regla."));
  }
  if (text.startsWith("remove ")) {
    const wanted: string = text.substring(7).trim();
    const keep = (r: Rule): boolean => ruleText(r) != wanted && r.kind + " " + ruleText(r) != wanted;
    const before: number = project.length + session.length;
    project = project.filter(keep);
    session = session.filter(keep);
    if (project.length + session.length == before) return err<string>("no hay ninguna regla guardada " + wanted + " (las de la configuración se quitan allí)");
    return saveProject() ? ok("done\nQuitada " + wanted) : err<string>("no se puede guardar en " + rulesFolder());
  }
  const rule = readLine(text, "proyecto");
  if (rule.isOk() == false) return err<string>(rule.error());
  project.push(rule.value());
  return saveProject() ? ok("done\nGuardada para este proyecto: " + rule.value().kind + " " + ruleText(rule.value())) : err<string>("no se puede guardar en " + rulesFolder());
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "start:permissions") return ok(automatic() ? "permisos: solo se pregunta por lo delicado (/permissions ask para preguntar por todo)" : "permisos: se pregunta por todo (/permissions auto para preguntar solo por lo delicado)");
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const values: string[] = parsed.value().contents;
  if (service == "command:permissions") return command(values[0].trim());
  if (values.length < 2) return err<string>("faltan datos");
  if (service == "hook:tool.check") return ok(check(values[0], values[1]));
  if (service == "permission:suggest") return ok(suggest(values[0], values[1]));
  if (service == "permission:remember") return remember(values[0], values[1]);
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  return ok(payload.split("\n").map((text: string): string => text.startsWith("  ") ? line("dim", text.trim()) : line(text.startsWith("· ") ? "plain" : "title", text)).join(""));
}
