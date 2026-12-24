// Un registro de lo que hace el agente: cada herramienta, por qué se ejecutó y qué devolvió. Servicios:
//
//   hook:tool.done   apunta la llamada
//   command:audit    /audit [n]: las últimas; /audit file: dónde está
//
// Va en ~/.pro-agent/audit/<carpeta>.jsonl, solo para su dueño y con las claves tapadas. Al pasar de 5 MB empieza otro y
// guarda el anterior (.1).
import process from "estatic:process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { jsonEscape } from "estatic:json";
import { parseInt } from "estatic:number";
import Date from "estatic:date";
import { charStart, option, parseTranscript } from "../common";
import { field, line } from "../views";
import { realPath } from "../paths";
import { cover, environmentSecrets, secretsIn } from "../guard/secrets";

const maxFile: number = 5242880;
let root: string = ".";
let known: string[] = [];

@dlexport("plugin_info") function info(): string { return "audit\nhook:tool.done,command:audit\ncommand:audit: lo que ha hecho el agente en esta carpeta"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  root = realPath(option(options, "tool_root", "."));
  known = environmentSecrets();
  return ok("");
}

function folder(): string { return (process.env["HOME"] ?? "") + "/.pro-agent/audit"; }
function file(): string { return folder() + "/" + root.replaceAll("/", "_") + ".jsonl"; }

function safe(text: string, size: number): string {
  // Se tapa antes de cortar: media clave no se reconoce.
  const clean: string = cover(text, secretsIn(text.replaceAll("\\n", "\n").replaceAll("\\\"", "\""), known));
  return jsonEscape(clean.length <= size ? clean : clean.substring(0, charStart(clean, size)) + "…");
}

function prepare(): void {
  if (existsSync(file())) {
    const about = statSync(file());
    if (about.isOk() == false || about.value().size < maxFile) return;
    renameSync(file(), file() + ".1");
  }
  mkdirSync(folder(), { recursive: true });
  spawnSync("/bin/sh", ["-c", "umask 077; chmod 700 \"$1\"; : >> \"$2\"", "sh", folder(), file()]);
}

function note(tool: string, args: string, how: string, result: string): Result<string> {
  prepare();
  const child: boolean = (process.env["PRO_AGENT_CHILD"] ?? "").length > 0;
  const row: string = "{\"time\":\"" + new Date().toISOString() + "\",\"tool\":\"" + jsonEscape(tool) + "\",\"how\":\"" + how + "\"" + (child ? ",\"child\":true" : "")
    + ",\"args\":\"" + safe(args, 2000) + "\",\"result\":\"" + safe(result, 500) + "\"}\n";
  return appendFileSync(file(), row).isOk() ? ok("pass") : err<string>("no se puede escribir en " + file());
}

function shown(row: string): string {
  const args: string = field(row, "args");
  const what: string = ["command", "path", "url", "query", "pattern", "prompt"].map((name: string): string => field(args, name)).filter((text: string): boolean => text.length > 0).slice(0, 1).join("");
  const how: string = field(row, "how");
  const reason: string = how == "approved" ? "lo aceptaste" : how == "denied" ? "no se hizo" : how == "auto" ? "automático" : "permitido";
  return field(row, "time").substring(0, 19).replace("T", " ") + "  " + field(row, "tool") + "  " + (what.length > 0 ? what : args).split("\n")[0] + "\n  " + reason + (field(row, "child") == "true" ? " · agente encargado" : "");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const values: string[] = parsed.value().contents;
  if (service == "hook:tool.done") return values.length < 4 ? err<string>("faltan datos") : note(values[0], values[1], values[2], values[3]);
  if (service == "command:audit") {
    const asked: string = values[0].trim();
    if (asked == "file") return ok("done\n" + file());
    const read = readFileSync(file());
    if (read.isOk() == false) return ok("done\nAún no hay nada apuntado en esta carpeta.");
    const count: number = asked.length == 0 ? 20 : Math.max(1, parseInt(asked));
    return ok("done\n" + read.value().trimEnd().split("\n").slice(-count).map(shown).join("\n"));
  }
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  return ok(payload.split("\n").map((text: string): string => text.startsWith("  ") ? line("dim", text.trim()) : line("plain", text)).join(""));
}
