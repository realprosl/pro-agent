// Una petición de un plugin (a un buscador, a un proveedor de modelos), hecha con curl. La configuración (puede llevar la clave) y la respuesta van en
// ficheros que solo lee la persona y que se borran al acabar.
import process from "estatic:process";
import { spawnSync } from "estatic:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "estatic:fs";
import { shellQuote, wholeNumber } from "../common";

let base: string = "";          // los ficheros de la petición en curso

/** Lo que ha contestado. `status` vacío: sin respuesta; `body` es entonces lo que dijo curl. `wait`: los segundos que pide
    esperar el servidor (Retry-After), o 0. */
export interface Answer { known: boolean; status: string; body: string; wait: number; }

export function forget(): void {
  if (base.length == 0) return;
  for (const end of [".curl", ".out"]) { if (existsSync(base + end)) rmSync(base + end); }
  base = "";
}

function quoted(text: string): string { return "\"" + text.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"").replaceAll("\n", "").replaceAll("\r", "") + "\""; }

/** Deja la petición preparada y devuelve la orden ("exec\n…"). `name` distingue los ficheros de cada plugin. */
export function post(name: string, url: string, headers: string[], body: string, seconds: number): Result<string> {
  return prepare(name, url, ["Content-Type: application/json", ...headers], "data-binary = " + quoted(body) + "\n", seconds);
}

/** Lo mismo, para leer una dirección. */
export function get(name: string, url: string, headers: string[], seconds: number): Result<string> { return prepare(name, url, headers, "", seconds); }

function prepare(name: string, url: string, headers: string[], data: string, seconds: number): Result<string> {
  forget();
  const folder: string = (process.env["HOME"] ?? "") + "/.pro-agent/tmp";
  mkdirSync(folder, { recursive: true });
  if (existsSync(folder) == false) return err<string>("no se puede crear " + folder);
  base = folder + "/" + name + "-" + numberToString(process.pid);
  spawnSync("/bin/sh", ["-c", "umask 077; rm -f \"$1.curl\" \"$1.out\"; : > \"$1.curl\"; : > \"$1.out\"", "sh", base]);
  const config: string = "silent\nshow-error\nconnect-timeout = 15\nmax-time = " + numberToString(seconds) + "\nmax-filesize = 5000000\nurl = " + quoted(url) + "\n"
    + headers.map((header: string): string => "header = " + quoted(header) + "\n").join("")
    + data + "output = " + quoted(base + ".out") + "\nwrite-out = \"http: %{http_code} %header{retry-after}\"\n";
  if (writeFileSync(base + ".curl", config).isOk() == false) return err<string>("no se puede escribir en " + folder);
  return ok("exec\n" + numberToString(seconds + 10) + "\ncurl -q -K " + shellQuote(base + ".curl"));
}

/** Lee la respuesta, con lo que ha escrito la orden. `known` es false si no había ninguna petición. */
export function received(result: string): Answer {
  const nothing: Answer = { known: false, status: "", body: "", wait: 0 };
  if (base.length == 0) return nothing;
  const saved = readFileSync(base + ".out");
  forget();
  const mark: number = result.lastIndexOf("http: ");
  if (mark < 0) return nothing;
  const code: string = result.substring(mark + 6, Math.min(result.length, mark + 9));
  const raw: string = saved.isOk() ? saved.value() : "";
  // Puede ser una fecha, o la palabra sin cambiar en un curl antiguo.
  const after: string = result.substring(Math.min(result.length, mark + 9)).trim().split("\n")[0];
  const wait: number = Math.min(3600, Math.max(0, wholeNumber(after)));
  return { known: true, status: code == "000" ? "" : code, body: raw.length == 0 ? result.substring(0, mark).trim() : raw, wait: wait };
}

// Un buscador que falla descansa un rato: mientras, no se le pide nada.
let resting: string[] = [];
let until: number[] = [];

/** Tras una respuesta que no ha valido. `who` es el servicio y la cuenta (su dirección). */
export function rest(who: string, got: Answer): void {
  // Saturado, o caído: un minuto. Sin saldo, sin permiso o sin esa función: un cuarto de hora.
  const seconds: number = got.wait > 0 ? got.wait : got.status == "429" || got.status.length == 0 || got.status.startsWith("5") ? 60 : 900;
  const at: number = resting.indexOf(who);
  if (at >= 0) { until[at] = Date.now() + seconds * 1000; return; }
  resting.push(who);
  until.push(Date.now() + seconds * 1000);
}
export function isResting(who: string): boolean {
  const at: number = resting.indexOf(who);
  return at >= 0 && Date.now() < until[at];
}

const mark: string = "[buscado con ";

/** Lo que ha encontrado un proveedor, marcado para que tool_web sepa que viene de internet. */
export function foundBy(name: string, text: string): string { return mark + name + "]\n" + text; }
export function isFound(result: string): boolean { return result.startsWith(mark); }
