// Modelos guardados: cada uno con su proveedor, la variable de su clave y su contexto. Se
// eligen con /model, con --model o con las flechas (/models). Servicios:
//
//   model:find       un nombre -> sus ajustes para llm:use ("clave=valor", uno por línea);
//                    "" si no está guardado, o un error si le falta la clave
//   model:default    "" -> con cuál se empieza ("" con el de la configuración)
//   model:list       "" -> la lista, para --models
//   secrets:models   "" -> las variables con claves, que bash no debe ver
//   command:models   /models: elegir, añadir, quitar
//   complete:models  los nombres detrás de /model y de /models default|remove
//
// Se guardan en ~/.pro-agent/models, uno por línea, como se escriben en /models add. Nunca
// llevan la clave, solo el nombre de la variable de entorno donde está.
import process from "estatic:process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "estatic:fs";
import { option, record, parseTranscript } from "../common";
import { line } from "../views";

interface Saved { name: string; model: string; url: string; key: string; context: string; thinking: string; }

// El de la configuración (o el de OPENAI_*), que no se guarda aquí.
const baseName: string = "base";
const usage: string = "uso: /models add nombre model=… [url=https://…] [key=VARIABLE] [context=tokens] [thinking=off]";

let saved: Saved[] = [];
let preferred: string = "";
let baseModel: string = "";
let fromEnv: boolean = false;

function folder(): string { return (process.env["HOME"] ?? "") + "/.pro-agent"; }
function file(): string { return folder() + "/models"; }

@dlexport("plugin_info") function info(): string { return "models\nmodel:find,model:default,model:list,secrets:models,command:models,complete:models\ncommand:models: modelos guardados"; }

function digits(text: string): boolean { return text.split("").every((c: string): boolean => c >= "0" && c <= "9"); }

// El nombre de una variable de entorno. Una clave pegada por error no suele parecerlo.
function variable(text: string): boolean {
  if (text.length > 60 || digits(text.substring(0, 1))) return false;
  return text.split("").every((c: string): boolean => c == "_" || (c >= "A" && c <= "Z") || digits(c));
}

// "nombre model=… url=…"
function parse(text: string): Result<Saved, string> {
  const words: string[] = text.split(" ").filter((word: string): boolean => word.length > 0);
  if (words.length < 2 || words[0].includes("=")) return err<Saved>(usage);
  const out: Saved = { name: words[0], model: "", url: "", key: "", context: "", thinking: "" };
  if (out.name == baseName) return err<Saved>(baseName + " es el de la configuración: elige otro nombre");
  for (const word of words.slice(1)) {
    const at: number = word.indexOf("=");
    const name: string = at < 0 ? word : word.substring(0, at);
    const value: string = at < 0 ? "" : word.substring(at + 1);
    if (value.length == 0) return err<Saved>("a " + name + " le falta el valor\n" + usage);
    if (name == "model") out.model = value;
    else if (name == "url") out.url = value;
    else if (name == "key") out.key = value;
    else if (name == "context") out.context = value;
    else if (name == "thinking") out.thinking = value;
    else return err<Saved>("no existe el ajuste " + name + "\n" + usage);
  }
  if (out.model.length == 0) return err<Saved>("falta model=…\n" + usage);
  if (out.url.length > 0 && out.url.startsWith("https://") == false && out.url.startsWith("http://") == false) return err<Saved>("url empieza por https:// o http://");
  if (out.key.length > 0 && variable(out.key) == false) return err<Saved>("key es el nombre de la variable de entorno donde está la clave, en mayúsculas, no la clave");
  if (out.key.length > 0 && out.url.length == 0) return err<Saved>("con key hace falta url: la clave solo se manda a su proveedor");
  if (digits(out.context) == false) return err<Saved>("context es un número de tokens");
  return ok(out);
}

function settings(m: Saved): string[] {
  return [["model", m.model], ["url", m.url], ["key", m.key], ["context", m.context], ["thinking", m.thinking]]
    .filter((pair: string[]): boolean => pair[1].length > 0).map((pair: string[]): string => pair[0] + "=" + pair[1]);
}

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  fromEnv = (process.env["OPENAI_BASE_URL"] ?? "").length > 0;
  baseModel = fromEnv ? process.env["OPENAI_MODEL"] ?? "" : option(options, "llm_model", "");
  saved = [];
  preferred = "";
  if (existsSync(file()) == false) return ok("");
  const text = readFileSync(file());
  if (text.isOk() == false) return err<string>("no se puede leer " + file());
  for (const raw of text.value().split("\n")) {
    const row: string = raw.trim();
    if (row.length == 0 || row.startsWith("#")) continue;
    if (row.startsWith("default ")) { preferred = row.substring(8).trim(); continue; }
    const one = parse(row);
    if (one.isOk() == false) return err<string>(file() + ": " + one.error());
    saved.push(one.value());
  }
  return ok("");
}

function save(): boolean {
  mkdirSync(folder(), { recursive: true });
  const rows: string[] = saved.map((m: Saved): string => m.name + " " + settings(m).join(" ") + "\n");
  return writeFileSync(file(), (preferred.length > 0 ? "default " + preferred + "\n" : "") + rows.join("")).isOk();
}

function named(name: string): Saved[] { return saved.filter((m: Saved): boolean => m.name == name); }
function lacksKey(m: Saved): boolean { return m.key.length > 0 && (process.env[m.key] ?? "").length == 0; }

function find(name: string): Result<string> {
  if (name == baseName) return ok("base=on");
  for (const m of named(name)) {
    if (lacksKey(m)) return err<string>("para usar " + name + " falta la variable de entorno " + m.key);
    return ok(settings(m).join("\n"));
  }
  return ok("");
}

// "deepseek-flash · api.deepseek.com · por defecto"
function detail(m: Saved): string {
  const parts: string[] = [m.model];
  if (m.url.length > 0) parts.push(m.url.split("/")[2]);
  if (m.context.length > 0) parts.push(m.context + " tokens");
  if (lacksKey(m)) parts.push("falta " + m.key);
  if (m.name == preferred) parts.push("por defecto");
  return parts.join(" · ");
}
function baseDetail(): string { return baseModel + " · " + (fromEnv ? "variables OPENAI_*" : "configuración") + (preferred.length == 0 ? " · por defecto" : ""); }

function list(): string { return [baseName + "\t" + baseDetail(), ...saved.map((m: Saved): string => m.name + "\t" + detail(m))].join("\n"); }

// Los de otros plugins ("chatgpt/<modelo>"), que llegan con cada orden: "nombre\ndetalle".
let available: string[] = [];
function offered(name: string): boolean { return available.some((row: string): boolean => name == row.split("\n")[0] || name == row.split("/")[0]); }

function choose(): string {
  const rows: string[] = [list(), ...available.map((row: string): string => row.replace("\n", "\t") + (row.split("\n")[0] == preferred ? " · por defecto" : ""))];
  const options: string[] = rows.join("\n").split("\n").map((row: string): string => {
    const parts: string[] = row.split("\t");
    return record("option", parts[0] + "\n/model " + parts[0] + "\n" + parts[1]);
  });
  return "choose\nModelo\n" + options.join("");
}

function stored(text: string): Result<string> { return save() ? ok("done\n" + text) : err<string>("no se puede guardar en " + file()); }

function command(text: string): Result<string> {
  if (text.length == 0) {
    if (saved.length > 0 || available.length > 0) return ok(choose());
    return ok("done\nNo hay modelos guardados; se usa " + baseModel + ".\n" + usage + "\nEjemplo: /models add local model=qwen3 url=http://localhost:11434/v1");
  }
  const space: number = text.indexOf(" ");
  const action: string = space < 0 ? text : text.substring(0, space);
  const rest: string = space < 0 ? "" : text.substring(space + 1).trim();
  if (action == "add") {
    const one = parse(rest);
    if (one.isOk() == false) return err<string>(one.error());
    const fresh: Saved = one.value();
    saved = named(fresh.name).length == 0 ? [...saved, fresh] : saved.map((m: Saved): Saved => m.name == fresh.name ? fresh : m);
    return stored("Guardado " + fresh.name + ". Para usarlo: /model " + fresh.name + (lacksKey(fresh) ? "\nOjo: falta la variable de entorno " + fresh.key + "; expórtala antes de abrir pro-agent" : ""));
  }
  if (action == "remove" || action == "default") {
    if (rest != baseName && named(rest).length == 0 && (action == "default" && offered(rest)) == false) return err<string>("no hay ningún modelo guardado " + rest);
    if (action == "default") {
      preferred = rest == baseName ? "" : rest;
      return stored("Desde la próxima vez se empieza con " + rest);
    }
    if (rest == baseName) return err<string>("el de la configuración no se quita aquí");
    saved = saved.filter((m: Saved): boolean => m.name != rest);
    if (preferred == rest) preferred = "";
    return stored("Quitado " + rest);
  }
  return err<string>("uso: /models · /models add … · /models default nombre · /models remove nombre");
}

// Los nombres que encajan detrás de `order`. El que está en uso, el primero.
function names(order: string, typed: string, others: string[], current: string): string {
  const rows: string[] = [...list().split("\n"), ...others.map((row: string): string => row.replace("\n", "\t"))]
    .filter((row: string): boolean => (order + row).startsWith(typed));
  const rank = (row: string): number => { const name: string = row.split("\t")[0]; return order + name == typed ? 0 : name == current ? 1 : 2; };
  return [0, 1, 2].map((n: number): string => rows.filter((row: string): boolean => rank(row) == n).map((row: string): string => {
    const parts: string[] = row.split("\t");
    return record("run", parts[0] + "\n" + order + parts[0] + "\n" + parts[1] + (parts[0] == current ? " · en uso" : ""));
  }).join("")).join("");
}

const actions: string[][] = [["add", "guarda uno: nombre model=… url=… key=VARIABLE"], ["default", "con cuál se empieza"], ["remove", "quita uno guardado"]];

function completed(roles: string[], contents: string[]): string {
  const typed: string = contents[0];
  const others: string[] = contents.filter((text: string, i: number): boolean => roles[i] == "model");
  const current: string = contents.filter((text: string, i: number): boolean => roles[i] == "current").join("");
  if (typed.startsWith("/model ")) return names("/model ", typed, others, current);
  if (typed.startsWith("/models default ")) return names("/models default ", typed, others, current);
  if (typed.startsWith("/models remove ")) {
    return saved.filter((m: Saved): boolean => ("/models remove " + m.name).startsWith(typed)).map((m: Saved): string => record("run", m.name + "\n/models remove " + m.name + "\n" + detail(m))).join("");
  }
  if (typed.startsWith("/models ") == false) return "";
  return actions.filter((one: string[]): boolean => ("/models " + one[0]).startsWith(typed)).map((one: string[]): string => record("option", one[0] + "\n/models " + one[0] + " \n" + one[1])).join("");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "model:find") return find(payload);
  // Las variables OPENAI_* son para esta vez: mandan sobre lo guardado.
  if (service == "model:default") return ok(fromEnv ? "" : preferred);
  if (service == "model:list") return ok(list());
  if (service == "secrets:models") return ok(saved.map((m: Saved): string => m.key).filter((key: string): boolean => key.length > 0).join(","));
  if (service == "complete:models") {
    const parsed = parseTranscript(payload);
    return parsed.isOk() ? ok(completed(parsed.value().roles, parsed.value().contents)) : err<string>(parsed.error());
  }
  if (service == "command:models") {
    const parsed = parseTranscript(payload);
    if (parsed.isOk() == false) return err<string>(parsed.error());
    available = parsed.value().contents.filter((text: string, i: number): boolean => parsed.value().roles[i] == "available");
    return command(parsed.value().contents[0].trim());
  }
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  return ok(payload.split("\n").map((text: string, i: number): string => line(i == 0 ? "title" : "dim", text)).join(""));
}
