// Utilidades compartidas por los plugins (no forman parte del protocolo).
import { parseInt } from "estatic:number";

// Valor de `clave=valor` en un bloque de opciones (una por línea).
export function option(options: string, key: string, fallback: string): string {
  for (const line of options.split("\n")) {
    if (line.startsWith(key + "=")) return line.substring(key.length + 1);
  }
  return fallback;
}

// Transcripción: registros "<rol> <bytes>\n<contenido>\n" (el contenido puede llevar saltos de línea).
export class Transcript {
  roles: string[];
  contents: string[];
  constructor() { this.roles = []; this.contents = []; }
}

export function parseTranscript(text: string): Result<Transcript> {
  const result: Transcript = new Transcript();
  let pos: number = 0;
  while (pos < text.length) {
    const eol: number = text.indexOf("\n", pos);
    if (eol < 0) return err<Transcript>("transcripción mal formada");
    const header: string = text.substring(pos, eol);
    const space: number = header.indexOf(" ");
    if (space < 0) return err<Transcript>("transcripción mal formada");
    const length: number = parseInt(header.substring(space + 1));
    if (eol + 1 + length > text.length) return err<Transcript>("transcripción mal formada");
    result.roles.push(header.substring(0, space));
    result.contents.push(text.substring(eol + 1, eol + 1 + length));
    pos = eol + 1 + length + 1;
  }
  return ok(result);
}

// Un registro de la transcripción (lo que lee parseTranscript).
export function record(role: string, content: string): string {
  return role + " " + numberToString(content.length) + "\n" + content + "\n";
}
