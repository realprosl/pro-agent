// Las claves que se han escrito en pro-agent (la ventana de plugins/models.ts): ~/.pro-agent/keys, una por línea,
// NOMBRE=valor, que solo puede leer la persona. No están cifradas. Una variable exportada manda sobre la guardada.
//
// No se ponen en el entorno: así no le llegan a ninguna orden. Quien necesite una clave la pide aquí por su nombre.
import process from "estatic:process";
import { spawnSync } from "estatic:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "estatic:fs";

interface Key { name: string; value: string; }

function folder(): string { return (process.env["HOME"] ?? "") + "/.pro-agent"; }
function file(): string { return folder() + "/keys"; }

function stored(): Key[] {
  if (existsSync(file()) == false) return [];
  const text = readFileSync(file());
  if (text.isOk() == false) return [];
  return text.value().split("\n").filter((row: string): boolean => row.indexOf("=") > 0 && row.startsWith("#") == false).map((row: string): Key => {
    const at: number = row.indexOf("=");
    return { name: row.substring(0, at).trim(), value: row.substring(at + 1).trim() };
  });
}

export function isExported(name: string): boolean { return (process.env[name] ?? "").length > 0; }
export function isStored(name: string): boolean { return stored().some((k: Key): boolean => k.name == name && k.value.length > 0); }

/** La clave de esa variable, o "". */
export function keyValue(name: string): string {
  const exported: string = process.env[name] ?? "";
  if (exported.length > 0) return exported;
  for (const k of stored()) { if (k.name == name) return k.value; }
  return "";
}

/** Los valores guardados: para taparlos. */
export function storedValues(): string[] { return stored().map((k: Key): string => k.value).filter((value: string): boolean => value.length >= 8); }

/** Por qué no puede ser una clave, o "". */
export function keyProblem(value: string): string {
  if (value.length == 0) return "falta la clave";
  if (value.split("").every((c: string): boolean => c > " " && c <= "~") == false) return "una clave no lleva espacios ni acentos: ¿se ha pegado otra cosa?";
  return "";
}

/** La guarda, en lugar de la que hubiera. Con "", la quita. */
export function storeKey(name: string, value: string): boolean {
  mkdirSync(folder(), { recursive: true });
  const all: Key[] = [...stored().filter((k: Key): boolean => k.name != name), { name: name, value: value }];
  const rows: string[] = all.filter((k: Key): boolean => k.value.length > 0).map((k: Key): string => k.name + "=" + k.value + "\n");
  // Se crea ya cerrado a los demás, y se cambia de una vez: si algo falla, queda el de antes.
  const fresh: string = file() + ".new";
  if (spawnSync("/bin/sh", ["-c", "umask 077; rm -f \"$1\" && : > \"$1\"", "sh", fresh]).status != 0) return false;
  if (writeFileSync(fresh, rows.join("")).isOk() == false) return false;
  return spawnSync("mv", ["-f", fresh, file()]).status == 0;
}
