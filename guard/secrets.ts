// Encontrar claves en un texto y taparlas. Sin estado: lo usan plugins/guard_secrets.ts y plugins/audit.ts.
// Reconoce las que tienen una forma conocida, las líneas NOMBRE=valor de un .env, las que van en una dirección
// (usuario:clave@…), las claves privadas en PEM y los valores que se le den. Una que no se parezca a nada se le escapa.
import { spawnSync } from "estatic:child_process";

export const hidden: string = "[CLAVE-TAPADA]";

// Cómo empiezan y cuánto miden como poco.
interface Shape { start: string; size: number; }
const shapes: Shape[] = [
  { start: "sk-", size: 24 }, { start: "sk_live_", size: 20 }, { start: "rk_live_", size: 20 }, { start: "whsec_", size: 20 },
  { start: "ghp_", size: 30 }, { start: "gho_", size: 30 }, { start: "ghu_", size: 30 }, { start: "ghs_", size: 30 }, { start: "ghr_", size: 30 }, { start: "github_pat_", size: 40 },
  { start: "glpat-", size: 20 }, { start: "npm_", size: 36 }, { start: "pypi-", size: 40 }, { start: "hf_", size: 30 },
  { start: "AKIA", size: 20 }, { start: "ASIA", size: 20 }, { start: "AIza", size: 35 }, { start: "ya29.", size: 30 },
  { start: "xoxb-", size: 20 }, { start: "xoxp-", size: 20 }, { start: "xoxa-", size: 20 }, { start: "xapp-", size: 20 }, { start: "eyJ", size: 60 }
];
const words: string[] = ["KEY", "APIKEY", "TOKEN", "SECRET", "PASSWORD", "PASSWD", "PASS", "CREDENTIAL", "CREDENTIALS", "CLAVE", "CONTRASENA"];
const examples: string[] = ["password", "contraseña", "postgres", "changeme", "example", "secret", "xxxxxxxx", "undefined"];

function within(text: constRef<string>, at: number, extra: string): boolean {
  const c: number = text.charCodeAt(at);
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || extra.includes(text.charAt(at));
}

/** ¿Un nombre de variable que suele guardar una clave? */
export function namesSecret(name: string): boolean {
  const parts: string[] = name.toUpperCase().split("_");
  return parts.includes("PUBLIC") == false && parts.some((part: string): boolean => words.includes(part));
}

// ¿Puede ser una clave de verdad, y no código, una ruta o un ejemplo?
function plausible(value: string): boolean {
  if (value.length < 8 || examples.includes(value.toLowerCase()) || value.includes(hidden)) return false;
  if (["$", "<", "/", "~", ".", "{", "*", "%"].some((start: string): boolean => value.startsWith(start))) return false;
  return ["(", ")", " ", "\t", ";", "{", "["].some((mark: string): boolean => value.includes(mark)) == false;
}

function shaped(text: string): string[] {
  const out: string[] = [];
  for (const shape of shapes) {
    let at: number = text.indexOf(shape.start);
    while (at >= 0) {
      let end: number = at;
      while (end < text.length && within(text, end, "_-.")) end = end + 1;
      while (end > at && text.charAt(end - 1) == ".") end = end - 1;
      const value: string = text.substring(at, end);
      const alone: boolean = at == 0 || within(text, at - 1, "_-") == false;
      const digits: boolean = value.split("").some((c: string): boolean => c >= "0" && c <= "9");
      if (alone && digits && value.length >= shape.size && (shape.start != "eyJ" || value.split(".").length == 3) && out.includes(value) == false) out.push(value);
      at = text.indexOf(shape.start, Math.max(end, at + 1));
    }
  }
  return out;
}

function unquoted(value: string): string {
  const text: string = value.trim();
  for (const quote of ["\"", "'"]) { if (text.length > 1 && text.startsWith(quote) && text.indexOf(quote, 1) > 0) return text.substring(1, text.indexOf(quote, 1)); }
  return text.includes(" #") ? text.substring(0, text.indexOf(" #")).trim() : text;
}

// NOMBRE=valor, también tras "export" o tras el "fichero:línea:" de una búsqueda.
function assigned(row: string): string {
  const at: number = row.indexOf("=");
  if (at < 1 || row.charAt(at + 1) == "=") return "";
  let from: number = at;
  while (from > 0 && within(row, from - 1, "_")) from = from - 1;
  const name: string = row.substring(from, at);
  const before: string = row.substring(0, from).trim();
  // En minúsculas suele ser código, no configuración.
  if (name != name.toUpperCase() || namesSecret(name) == false || (before.length > 0 && before.endsWith("export") == false && before.endsWith(":") == false && before.endsWith("|") == false)) return "";
  const value: string = unquoted(row.substring(at + 1));
  return plausible(value) ? value : "";
}

function inAddress(row: string): string[] {
  const out: string[] = [];
  let at: number = row.indexOf("://");
  while (at >= 0) {
    let end: number = at + 3;
    while (end < row.length && " /\"'`<>\t".includes(row.charAt(end)) == false) end = end + 1;
    const host: string = row.substring(at + 3, end);
    const sign: number = host.lastIndexOf("@");
    const colon: number = host.indexOf(":");
    if (colon >= 0 && sign > colon) {
      const value: string = host.substring(colon + 1, sign);
      if (plausible(value)) out.push(value);
    }
    at = row.indexOf("://", end);
  }
  return out;
}

const pem: string = "PRIVATE KEY-----";

// Las claves privadas: se tapa todo lo que hay entre BEGIN y END (o hasta el final, si no está).
function withoutPem(text: string): string {
  let out: string = "";
  let rest: string = text;
  while (true) {
    const begin: number = rest.indexOf("-----BEGIN ");
    const open: number = begin < 0 ? -1 : rest.indexOf(pem, begin);
    if (open < 0 || open - begin > 40) {
      if (begin < 0 || open < 0) return out + rest;
      out = out + rest.substring(0, begin + 11);
      rest = rest.substring(begin + 11);
      continue;
    }
    const from: number = open + pem.length;
    const close: number = rest.indexOf("-----END ", from);
    out = out + rest.substring(0, from) + hidden;
    if (close < 0) return out;
    rest = rest.substring(close);
    // Pasado el END, que también dice PRIVATE KEY.
    const end: number = rest.indexOf(pem);
    if (end < 0) return out + rest;
    out = out + rest.substring(0, end + pem.length);
    rest = rest.substring(end + pem.length);
  }
  return out;
}

/** Las claves que hay en el texto, sin contar las privadas en PEM. */
export function secretsIn(text: string, known: string[]): string[] {
  const out: string[] = known.filter((value: string): boolean => value.length > 0 && text.includes(value));
  const add = (value: string): void => { if (value.length > 0 && out.includes(value) == false) out.push(value); };
  for (const value of shaped(text)) add(value);
  if (text.includes("=") || text.includes("://")) {
    for (const row of text.split("\n")) {
      if (row.includes("=")) add(assigned(row));
      if (row.includes("://")) { for (const value of inAddress(row)) add(value); }
    }
  }
  // Primero las largas: una puede ser parte de otra.
  out.sort((a: string, b: string): number => b.length - a.length);
  return out;
}

/** El texto con esas claves tapadas, y las privadas en PEM. */
export function cover(text: string, found: string[]): string {
  let out: string = text;
  for (const value of found) out = out.replaceAll(value, hidden);
  return out.includes("-----BEGIN ") ? withoutPem(out) : out;
}

/** Los valores de las variables del entorno que guardan claves. */
export function environmentSecrets(): string[] {
  const out: string[] = [];
  for (const row of spawnSync("env", []).stdout.split("\n")) {
    const at: number = row.indexOf("=");
    if (at > 0 && namesSecret(row.substring(0, at)) && plausible(row.substring(at + 1))) out.push(row.substring(at + 1));
  }
  return out;
}
