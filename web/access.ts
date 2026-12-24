// Entrar en un pro-agent que está en otro equipo: la clave del servidor, las que se guardan de
// otros y qué direcciones valen sin cifrar.
import { spawnSync } from "estatic:child_process";
import { randomBytes, toHex } from "estatic:crypto";
import { keyValue, storeKey } from "../keys";
import { wholeNumber } from "../common";

const own: string = "PRO_AGENT_SERVER_KEY";

/** La clave para entrar en este. La primera vez, o con `fresh`, se inventa una. "" si no se puede guardar. */
export function serverKey(fresh: boolean): string {
  const known: string = fresh ? "" : keyValue(own);
  if (known.length > 0) return known;
  const made: string = toHex(randomBytes(16));
  return made.length == 32 && storeKey(own, made) ? made : "";
}

// Los cuatro números de una dirección IPv4, o ninguno si no lo es ("10.malo.com" no lo es).
function numbers(host: string): number[] {
  const parts: number[] = host.split(".").map((part: string): number => part.length > 3 ? -1 : wholeNumber(part));
  return parts.length == 4 && parts.every((n: number): boolean => n >= 0 && n <= 255) ? parts : [];
}

// Este equipo, o una red privada: la de casa o una como Tailscale (100.64.0.0/10).
function isNear(host: string): boolean {
  const n: number[] = numbers(host);
  if (n.length == 0) return host == "localhost" || (host.includes("/") == false && [".local", ".lan", ".internal"].some((end: string): boolean => host.endsWith(end)));
  return n[0] == 127 || n[0] == 10 || (n[0] == 192 && n[1] == 168) || (n[0] == 172 && n[1] >= 16 && n[1] <= 31) || (n[0] == 100 && n[1] >= 64 && n[1] <= 127);
}

/** ¿Se puede escuchar aquí sin cifrar? Por qué no, o "". */
export function hostProblem(host: string): string {
  if (numbers(host).length == 0) return "--host es una dirección IP de este equipo, p. ej. 127.0.0.1";
  if (isNear(host)) return "";
  return `en ${host} la clave viajaría sin cifrar por internet. Escucha en 127.0.0.1 y pon delante un servidor con HTTPS (README, «En un servidor»)`;
}

/** La dirección completa de otro pro-agent, o un error si no es segura. */
export function remoteAddress(text: string): Result<string, string> {
  const address: string = text.startsWith("https://") || text.startsWith("http://") ? text : "https://" + text;
  const place: string = address.substring(address.indexOf("://") + 3).split("/")[0];
  if (place.length == 0 || place.split("").every((c: string): boolean => (c >= "a" && c <= "z") || (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") || "-.:".includes(c)) == false) return err<string>("no se entiende la dirección " + text);
  if (address.startsWith("http://") && isNear(place.split(":")[0]) == false) return err<string>("con http:// la clave viajaría sin cifrar: usa https://" + address.substring(7));
  return ok(address);
}

function nameOf(address: string): string {
  const place: string = address.substring(address.indexOf("://") + 3).split("/")[0].toUpperCase();
  return "PRO_AGENT_REMOTE_KEY_" + place.split("").map((c: string): string => (c >= "A" && c <= "Z") || (c >= "0" && c <= "9") ? c : "_").join("");
}

export function savedKey(address: string): string { return keyValue(nameOf(address)); }
export function saveKey(address: string, key: string): boolean { return storeKey(nameOf(address), key); }

/** La pide en el terminal, sin enseñarla. */
export function askKey(address: string): string {
  const asked = spawnSync("/bin/sh", ["-c", "exec 3</dev/tty 4>/dev/tty || exit 1; printf 'Clave de %s: ' \"$1\" >&4; old=$(stty -g <&3); trap 'stty \"$old\" <&3' EXIT INT TERM; stty -echo <&3; IFS= read -r key <&3; printf '\\n' >&4; printf %s \"$key\"", "sh", address]);
  return asked.status == 0 ? asked.stdout.trim() : "";
}
