// Modelos guardados: cada uno con su proveedor, la variable de su clave y su contexto. Se
// eligen con /model, con --model o con las flechas (/models). Con /models from se eligen de la lista
// que da el proveedor, y se guardan solos. Si falta una clave se pide en una ventana. Servicios:
//
//   model:find       un nombre -> sus ajustes para llm:use ("clave=valor", uno por línea);
//                    "" si no está guardado, o un error si le falta la clave
//   model:default    "" -> con cuál se empieza ("" con el de la configuración)
//   model:list       "" -> la lista, para --models
//   secrets:models   "" -> las variables con claves, que bash no debe ver
//   command:models   /models: elegir, buscar en un proveedor, añadir, quitar
//   panel:float:clave  la ventana donde se escribe una clave; se guarda aparte (keys.ts)
//   complete:models  los nombres detrás de /model y de /models default|remove, y los proveedores y sus modelos detrás de from
//
// Los modelos se guardan en ~/.pro-agent/models, uno por línea, como se escriben en /models add. Nunca
// llevan la clave, solo el nombre de la variable de entorno donde está.
import process from "estatic:process";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "estatic:fs";
import { option, record, parseTranscript } from "../common";
import { parseInt } from "estatic:number";
import { View, signal, theme, FILL, Box, Column, Text, TextInput } from "easy-ui/tui";
import { line } from "../views";
import { paintPanel, panelWidth } from "../panel";
import { isExported, isStored, keyProblem, keyValue, storeKey } from "../keys";
import { Answer, get, received } from "../search/http";
import { Offer, Provider, hostOf, matching, providers, readOffers, sameUrl, sizeOf } from "../models/catalog";

interface Saved { name: string; model: string; url: string; key: string; context: string; thinking: string; }

// El de la configuración (o el de OPENAI_*), que no se guarda aquí.
const baseName: string = "base";
const usage: string = "uso: /models add nombre model=… [url=https://…] [key=VARIABLE] [context=tokens] [thinking=off]";

let saved: Saved[] = [];
let preferred: string = "";
let baseModel: string = "";
let fromEnv: boolean = false;
// El proveedor de la configuración (key "" si no lleva clave).
let baseProvider: Provider = { name: "", url: "", key: "" };

function folder(): string { return (process.env["HOME"] ?? "") + "/.pro-agent"; }
function file(): string { return folder() + "/models"; }

@dlexport("plugin_info") function info(): string { return "models\nmodel:find,model:default,model:list,secrets:models,command:models,complete:models,panel:float:clave\ncommand:models: modelos guardados"; }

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
  const url: string = fromEnv ? process.env["OPENAI_BASE_URL"] ?? "" : option(options, "llm_base_url", "https://api.deepseek.com");
  const key: string = fromEnv ? ((process.env["OPENAI_API_KEY"] ?? "").length > 0 ? "OPENAI_API_KEY" : "none") : option(options, "llm_key_env", "DEEPSEEK_API_KEY");
  baseProvider = { name: "", url: url, key: key == "none" ? "" : key };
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
function ready(key: string): boolean { return key.length == 0 || keyValue(key).length > 0; }
function lacksKey(m: Saved): boolean { return ready(m.key) == false; }

function find(name: string): Result<string> {
  if (name == baseName) return ok("base=on");
  for (const m of named(name)) {
    if (lacksKey(m)) return err<string>("para usar " + name + " falta la variable de entorno " + m.key + " (o ponla aquí con /models key " + name + ")");
    return ok(settings(m).join("\n"));
  }
  return ok("");
}

// "deepseek-flash · api.deepseek.com · por defecto"
function detail(m: Saved): string {
  const parts: string[] = [m.model];
  if (m.url.length > 0) parts.push(hostOf(m.url));
  if (m.context.length > 0) parts.push(m.context + " tokens");
  if (lacksKey(m)) parts.push("falta " + m.key);
  if (m.name == preferred) parts.push("por defecto");
  return parts.join(" · ");
}
function baseDetail(): string { return baseModel + " · " + (fromEnv ? "variables OPENAI_*" : "configuración") + (ready(baseProvider.key) ? "" : " · falta " + baseProvider.key) + (preferred.length == 0 ? " · por defecto" : ""); }

function list(): string { return [baseName + "\t" + baseDetail(), ...saved.map((m: Saved): string => m.name + "\t" + detail(m))].join("\n"); }

// Los de otros plugins ("chatgpt/<modelo>"), que llegan con cada orden: "nombre\ndetalle".
let available: string[] = [];
function offered(name: string): boolean { return available.some((row: string): boolean => name == row.split("\n")[0] || name == row.split("/")[0]); }

// Cambia a uno; si le falta la clave, la pide antes.
function orderFor(name: string): string {
  const lacks: boolean = name == baseName ? ready(baseProvider.key) == false : named(name).some((m: Saved): boolean => lacksKey(m));
  return (lacks ? "/models key " : "/model ") + name;
}

function choose(): string {
  const rows: string[] = [list(), ...available.map((row: string): string => row.replace("\n", "\t") + (row.split("\n")[0] == preferred ? " · por defecto" : ""))];
  const options: string[] = rows.join("\n").split("\n").map((row: string): string => {
    const parts: string[] = row.split("\t");
    return record("option", parts[0] + "\n" + orderFor(parts[0]) + "\n" + parts[1]);
  });
  return "choose\nModelo\n" + options.join("") + record("option", "más…\n/models from\nbuscar en la lista de un proveedor");
}

// --- La lista de un proveedor ---

// Los que se han escrito en esta sesión con su dirección.
let written: Provider[] = [];
// Lo último que ha dado cada uno, para filtrar sin volver a pedirlo.
interface Catalog { url: string; offers: Offer[]; }
let catalogs: Catalog[] = [];
// Con más, no se eligen con las flechas: se escribe y se filtran.
const manyOffers: number = 40;

function allProviders(): Provider[] {
  const own: Provider[] = saved.filter((m: Saved): boolean => m.url.length > 0).map((m: Saved): Provider => { return { name: "", url: m.url, key: m.key }; });
  // El recién escrito va delante: si estaba con otra clave, vale la nueva.
  return providers([...written, baseProvider, ...own], ready);
}
function providerDetail(p: constRef<Provider>): string { return hostOf(p.url) + (ready(p.key) ? "" : " · falta " + p.key); }
// Los que se pueden usar ya, delante.
function sortedProviders(): Provider[] {
  const all: Provider[] = allProviders();
  return [...all.filter((p: Provider): boolean => ready(p.key)), ...all.filter((p: Provider): boolean => ready(p.key) == false)];
}

function offersOf(p: constRef<Provider>): Offer[] {
  for (const one of catalogs) { if (one.url == p.url) return one.offers; }
  return [];
}

function savedAs(p: constRef<Provider>, id: string): string {
  for (const m of saved) { if (m.model == id && m.url.length > 0 && sameUrl(m.url, p.url)) return m.name; }
  return "";
}

// "option" para una lista (choose) o "run" para el autocompletado: elegirlo lo guarda y lo usa.
function offerRow(kind: string, p: constRef<Provider>, o: constRef<Offer>): string {
  const name: string = savedAs(p, o.id);
  const size: string = sizeOf(o.context, o.context.length > 0 ? parseInt(o.context) : 0);
  const details: string[] = [size, name.length > 0 ? "guardado" : ""].filter((text: string): boolean => text.length > 0);
  return record(kind, o.id + "\n/models use " + p.name + "/" + o.id + "\n" + details.join(" · "));
}

// "openrouter/claude" o "openrouter claude": el proveedor y lo que se busca.
function splitProvider(text: string): string[] {
  const at: number = text.split("").findIndex((c: string): boolean => c == "/" || c == " ");
  return at < 0 ? [text, ""] : [text.substring(0, at), text.substring(at + 1).trim()];
}
function providerNamed(name: string): Provider[] { return allProviders().filter((p: Provider): boolean => p.name == name); }

const fromUsage: string = "uso: /models from [proveedor[/lo que se busca]] · /models from https://… [key=VARIABLE]";

// Uno con su dirección: queda para esta sesión, y con el primer modelo que se elija, guardado.
function write(text: string): Result<string, string> {
  const words: string[] = text.split(" ").filter((word: string): boolean => word.length > 0);
  const one = parse("x model=x url=" + words.join(" "));
  if (one.isOk() == false || one.value().context.length > 0 || one.value().thinking.length > 0) return err<string>(one.isOk() ? fromUsage : one.error().split("\n")[0] + "\n" + fromUsage);
  const fresh: Provider = { name: "", url: one.value().url, key: one.value().key };
  written = [fresh, ...written.filter((p: Provider): boolean => sameUrl(p.url, fresh.url) == false)];
  for (const p of allProviders()) { if (sameUrl(p.url, fresh.url)) return ok(p.name); }
  return err<string>(fromUsage);
}

// `answered`: lo que ha escrito curl; vacío la primera vez.
function from(text: string, answered: string[]): Result<string> {
  if (text.length == 0) {
    return ok("choose\nProveedor\n" + sortedProviders().map((p: Provider): string => record("option", p.name + "\n/models from " + p.name + "\n" + providerDetail(p))).join(""));
  }
  let asked: string[] = splitProvider(text);
  if (text.startsWith("https://") || text.startsWith("http://")) {
    const name = write(text);
    if (name.isOk() == false) return err<string>(name.error());
    asked = [name.value(), ""];
  }
  const filter: string = asked[1];
  const found: Provider[] = providerNamed(asked[0]);
  if (found.length == 0) return err<string>("no se conoce el proveedor " + asked[0] + "\n" + fromUsage);
  const p: Provider = found[0];
  if (ready(p.key) == false) return askKey(p.name, p.url, p.key, "/models from " + p.name + (filter.length > 0 ? "/" + filter : ""));
  // Buscando vale lo que ya dio; sin buscar se le vuelve a pedir.
  if (answered.length == 0 && (filter.length == 0 || offersOf(p).length == 0)) {
    return get("models", (p.url.endsWith("/") ? p.url.substring(0, p.url.length - 1) : p.url) + "/models", p.key.length > 0 ? ["Authorization: Bearer " + keyValue(p.key)] : [], 30);
  }
  if (answered.length > 0) {
    const read = readAnswer(p, received(answered[0]));
    if (read.isOk() == false) return err<string>(read.error());
    catalogs = [...catalogs.filter((c: Catalog): boolean => c.url != p.url), { url: p.url, offers: read.value() }];
  }
  const all: Offer[] = offersOf(p);
  const fits: Offer[] = matching(all, filter);
  if (fits.length == 0) return err<string>(all.length == 0 ? p.name + " no tiene ningún modelo para conversar" : "ningún modelo de " + p.name + " lleva «" + filter + "»");
  if (filter.length == 0 && fits.length > manyOffers) {
    return ok("do\n" + record("notice", p.name + " tiene " + numberToString(fits.length) + " modelos: sigue escribiendo parte del nombre para buscar") + record("insert", "/models from " + p.name + "/"));
  }
  return ok("choose\nModelos de " + p.name + "\n" + fits.map((o: Offer): string => offerRow("option", p, o)).join(""));
}

function readAnswer(p: constRef<Provider>, got: Answer): Result<Offer[], string> {
  if (got.known == false || got.status.length == 0) return err<Offer[]>("no se ha podido preguntar a " + p.name + " (" + p.url + ")" + (got.body.length > 0 ? ": " + got.body : ""));
  if (got.status == "401" || got.status == "403") return err<Offer[]>(p.name + (p.key.length > 0 ? " no acepta la clave de " + p.key + (isExported(p.key) ? "" : "; para cambiarla: /models key " + p.name) : " pide una clave: /models from " + p.url + " key=VARIABLE"));
  if (got.status != "200") return err<Offer[]>(p.name + " no da su lista de modelos (responde " + got.status + "); se puede guardar a mano:\n" + usage);
  const offers = readOffers(got.body);
  return offers.isOk() ? ok(offers.value()) : err<Offer[]>(p.name + " " + offers.error());
}

// --- Las claves ---

// Lo que se está pidiendo: de quién, su variable y la orden con la que se sigue.
interface Wanted { who: string; url: string; key: string; next: string; }
const nobody: Wanted = { who: "", url: "", key: "", next: "" };
const wanted = signal<Wanted>(nobody);
const typedKey = signal<string>("");
const keyError = signal<string>("");
// Lo que se ha pedido con la última tecla.
let keyOrders: string = "";

function askKey(who: string, url: string, key: string, next: string): Result<string> {
  wanted.set({ who: who, url: url, key: key, next: next });
  typedKey.set("");
  keyError.set("");
  return ok("do\n" + record("notice", isStored(key) ? "clave nueva de " + who + ": ponla en la ventana" : "a " + who + " le falta la clave: ponla en la ventana, o exporta " + key + " antes de abrir pro-agent") + record("open", "clave"));
}

function keepKey(text: string): void {
  const w: Wanted = wanted.peek();
  const value: string = text.trim();
  const problem: string = keyProblem(value);
  if (problem.length > 0) { keyError.set(problem); return; }
  if (storeKey(w.key, value) == false) { keyError.set("no se puede guardar en ~/.pro-agent/keys"); return; }
  typedKey.set("");
  keyOrders = record("close", "clave") + record("notice", "clave de " + w.who + " guardada") + record("command", w.next);
}

function Clave(): View {
  const t = theme();
  const w: Wanted = wanted.get();
  return Column({ width: Math.min(64, panelWidth.get()) },
    Text(`Pega la clave de ${hostOf(w.url)} (${w.key})`),
    Box({ width: FILL, focused: true }, TextInput({ bind: typedKey, onSubmit: keepKey, mask: "•", placeholder: "aquí" })),
    Text(keyError.get().length > 0 ? keyError.get() : "Se guarda sin cifrar en ~/.pro-agent/keys (solo tu usuario)", { color: keyError.get().length > 0 ? t.danger : t.muted }),
    Text("enter la guarda y sigue", { color: t.muted }));
}

function keyWindow(payload: string): string {
  keyOrders = "";
  const painted: string = paintPanel("clave de " + wanted.peek().who, Clave, payload);
  return painted + keyOrders;
}

// /models key [de quién [remove]]
function keyCommand(text: string): Result<string> {
  if (text.length == 0) {
    const state = (key: string): string => key + (isExported(key) ? " · exportada" : isStored(key) ? " · guardada" : " · falta");
    return ok("choose\nClaves\n" + sortedProviders().filter((p: Provider): boolean => p.key.length > 0).map((p: Provider): string => record("option", p.name + "\n/models key " + p.name + "\n" + state(p.key))).join(""));
  }
  const words: string[] = text.split(" ").filter((word: string): boolean => word.length > 0);
  const own: Wanted[] = [
    ...[baseProvider].filter((p: Provider): boolean => words[0] == baseName).map((p: Provider): Wanted => { return { who: baseName, url: p.url, key: p.key, next: "/model " + baseName }; }),
    ...named(words[0]).map((m: Saved): Wanted => { return { who: m.name, url: m.url, key: m.key, next: "/model " + m.name }; }),
    ...providerNamed(words[0]).map((p: Provider): Wanted => { return { who: p.name, url: p.url, key: p.key, next: "/models from " + p.name }; })
  ].filter((w: Wanted): boolean => w.key.length > 0);
  // Lo escrito no se repite: puede ser una clave.
  if (own.length == 0 || words.length > 2 || (words.length == 2 && words[1] != "remove")) return err<string>("uso: /models key [modelo o proveedor [remove]]. La clave se escribe en la ventana, no aquí");
  const w: Wanted = own[0];
  if (words.length == 2) {
    if (isStored(w.key) == false) return err<string>("no hay ninguna clave guardada de " + w.who);
    return storeKey(w.key, "") ? ok("done\nQuitada la clave de " + w.who) : err<string>("no se puede guardar en ~/.pro-agent/keys");
  }
  if (isExported(w.key)) return err<string>("la clave de " + w.who + " es la de la variable exportada " + w.key + ", que manda sobre la guardada: cámbiala ahí");
  return askKey(w.who, w.url, w.key, w.next);
}

// Se llama como el modelo; si ese nombre ya es de otro, con el proveedor delante.
function freeName(p: constRef<Provider>, id: string): string {
  const taken = (name: string): boolean => name == baseName || name == "default" || named(name).length > 0 || offered(name);
  let name: string = id;
  let n: number = 1;
  while (taken(name)) { name = p.name + ":" + id + (n > 1 ? "#" + numberToString(n) : ""); n = n + 1; }
  return name;
}

// Guarda uno de la lista (si no lo estaba) y se pasa a él.
function pick(text: string): Result<string> {
  const asked: string[] = splitProvider(text);
  const found: Provider[] = providerNamed(asked[0]);
  if (found.length == 0 || asked[1].length == 0) return err<string>("uso: /models use proveedor/modelo");
  const p: Provider = found[0];
  const before: string = savedAs(p, asked[1]);
  if (before.length > 0) return ok("do\n" + record("model", before));
  const sizes: string[] = offersOf(p).filter((o: Offer): boolean => o.id == asked[1]).map((o: Offer): string => o.context);
  const one = parse(freeName(p, asked[1]) + " model=" + asked[1] + " url=" + p.url + (p.key.length > 0 ? " key=" + p.key : "") + (sizes.length > 0 && sizes[0].length > 0 ? " context=" + sizes[0] : ""));
  if (one.isOk() == false) return err<string>(one.error());
  const fresh: Saved = one.value();
  saved = [...saved, fresh];
  if (save() == false) return err<string>("no se puede guardar en " + file());
  return ok("do\n" + record("notice", "guardado " + fresh.name) + record("model", fresh.name));
}

function stored(text: string): Result<string> { return save() ? ok("done\n" + text) : err<string>("no se puede guardar en " + file()); }

function command(text: string, answered: string[]): Result<string> {
  if (text.length == 0) return ok(choose());
  const space: number = text.indexOf(" ");
  const action: string = space < 0 ? text : text.substring(0, space);
  const rest: string = space < 0 ? "" : text.substring(space + 1).trim();
  if (action == "from") return from(rest, answered);
  if (action == "use") return pick(rest);
  if (action == "key") return keyCommand(rest);
  if (action == "add") {
    const one = parse(rest);
    if (one.isOk() == false) return err<string>(one.error());
    const fresh: Saved = one.value();
    saved = named(fresh.name).length == 0 ? [...saved, fresh] : saved.map((m: Saved): Saved => m.name == fresh.name ? fresh : m);
    return stored("Guardado " + fresh.name + ". Para usarlo: /model " + fresh.name + (lacksKey(fresh) ? "\nOjo: falta la variable de entorno " + fresh.key + "; al elegirlo se pide (o expórtala antes de abrir pro-agent)" : ""));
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
  return err<string>("uso: /models · /models from [proveedor] · /models key [proveedor] · /models add … · /models default nombre · /models remove nombre");
}

// Los nombres que encajan detrás de `order`. El que está en uso, el primero.
function names(order: string, typed: string, others: string[], current: string): string {
  const rows: string[] = [...list().split("\n"), ...others.map((row: string): string => row.replace("\n", "\t"))]
    .filter((row: string): boolean => (order + row).startsWith(typed));
  const rank = (row: string): number => { const name: string = row.split("\t")[0]; return order + name == typed ? 0 : name == current ? 1 : 2; };
  return [0, 1, 2].map((n: number): string => rows.filter((row: string): boolean => rank(row) == n).map((row: string): string => {
    const parts: string[] = row.split("\t");
    return record("run", parts[0] + "\n" + (order == "/model " ? orderFor(parts[0]) : order + parts[0]) + "\n" + parts[1] + (parts[0] == current ? " · en uso" : ""));
  }).join("")).join("");
}

const actions: string[][] = [["from", "elegir de la lista de un proveedor"], ["key", "poner o cambiar una clave"], ["add", "guarda uno: nombre model=… url=… key=VARIABLE"], ["default", "con cuál se empieza"], ["remove", "quita uno guardado"]];

// Detrás de "/models from ": los proveedores y, con uno ya preguntado, sus modelos.
function searched(text: string): string {
  const asked: string[] = splitProvider(text);
  if (text.length > asked[0].length) return providerNamed(asked[0]).map((p: Provider): string => matching(offersOf(p), asked[1]).map((o: Offer): string => offerRow("run", p, o)).join("")).join("");
  return sortedProviders().filter((p: Provider): boolean => p.name.startsWith(text)).map((p: Provider): string => record("run", p.name + "\n/models from " + p.name + "\n" + providerDetail(p))).join("");
}

function completed(roles: string[], contents: string[]): string {
  const typed: string = contents[0];
  const others: string[] = contents.filter((text: string, i: number): boolean => roles[i] == "model");
  const current: string = contents.filter((text: string, i: number): boolean => roles[i] == "current").join("");
  if (typed.startsWith("/model ")) return names("/model ", typed, others, current);
  if (typed.startsWith("/models default ")) return names("/models default ", typed, others, current);
  if (typed.startsWith("/models from ")) return searched(typed.substring(13));
  if (typed.startsWith("/models key ")) {
    return sortedProviders().filter((p: Provider): boolean => p.key.length > 0 && ("/models key " + p.name).startsWith(typed)).map((p: Provider): string => record("run", p.name + "\n/models key " + p.name + "\n" + p.key)).join("");
  }
  if (typed.startsWith("/models remove ")) {
    return saved.filter((m: Saved): boolean => ("/models remove " + m.name).startsWith(typed)).map((m: Saved): string => record("run", m.name + "\n/models remove " + m.name + "\n" + detail(m))).join("");
  }
  if (typed.startsWith("/models ") == false) return "";
  return actions.filter((one: string[]): boolean => ("/models " + one[0]).startsWith(typed)).map((one: string[]): string => record("option", one[0] + "\n/models " + one[0] + " \n" + one[1])).join("");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "panel:float:clave") return ok(keyWindow(payload));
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
    return command(parsed.value().contents[0].trim(), parsed.value().contents.filter((text: string, i: number): boolean => parsed.value().roles[i] == "result"));
  }
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal" || service != "command:models") return ok("");
  return ok(payload.split("\n").map((text: string, i: number): string => line(i == 0 ? "title" : "dim", text)).join(""));
}
