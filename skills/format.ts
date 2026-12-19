// El formato SKILL.md (agentskills.io): cabecera YAML entre "---" y el texto.
// De la cabecera solo se leen los campos de primer nivel que hacen falta.

import { charStart } from "../common";

export class Skill {
  name: string; description: string; body: string; manual: boolean;   // manual: solo la usa la persona
  folder: string; origin: string;
  constructor() { this.name = ""; this.description = ""; this.body = ""; this.manual = false; this.folder = ""; this.origin = ""; }
}

// 1-64 caracteres: minúsculas, cifras y guiones sueltos por dentro. También
// garantiza que el nombre vale como carpeta.
export function validName(name: string): boolean {
  if (name.length == 0 || name.length > 64 || name.startsWith("-") || name.endsWith("-") || name.includes("--")) return false;
  for (let i = 0; i < name.length; i++) {
    const c: number = name.charCodeAt(i);
    if ((c >= 97 && c <= 122) == false && (c >= 48 && c <= 57) == false && c != 45) return false;
  }
  return true;
}

// La descripción para la pantalla: está escrita para el modelo y puede ser larga.
export function summary(text: string): string {
  if (text.length <= 110) return text;
  const space: number = text.substring(0, 110).lastIndexOf(" ");
  return text.substring(0, space < 1 ? charStart(text, 110) : space) + "…";
}

function unquote(raw: string): string {
  const text: string = raw.trim();
  if (text.length >= 2 && text.startsWith("\"") && text.endsWith("\"")) {
    return text.substring(1, text.length - 1).replaceAll("\\n", " ").replaceAll("\\\"", "\"").replaceAll("\\\\", "\\");
  }
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) return text.substring(1, text.length - 1).replaceAll("''", "'");
  const comment: number = text.indexOf(" #");
  return comment < 0 ? text : text.substring(0, comment).trim();
}

// El valor de `key`, en una línea: admite comillas, bloques ("|", ">") y
// continuación sangrada. No exige comillas si lleva ": ", como hacen otros agentes.
function headerValue(lines: string[], key: string): string {
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith(key + ":") == false) continue;
    const first: string = lines[i].substring(key.length + 1).trim();
    const block: boolean = first.startsWith("|") || first.startsWith(">");
    const parts: string[] = block ? [] : [first];
    for (let j = i + 1; j < lines.length; j++) {
      const text: string = lines[j].trim();
      if (text.length > 0 && lines[j].startsWith(" ") == false && lines[j].startsWith("\t") == false) break;
      if (text.length > 0) parts.push(text);
    }
    const joined: string = parts.join(" ");
    return block ? joined : unquote(joined);
  }
  return "";
}

// `fallback` (la carpeta) sirve de nombre si el de la cabecera no vale.
export function parseSkill(source: string, fallback: string): Result<Skill, string> {
  let text: string = source.replaceAll("\r\n", "\n");
  if (text.startsWith("﻿")) text = text.substring(3);
  const lines: string[] = text.split("\n");
  if (lines[0].trim() != "---") return err<Skill>("no empieza con una cabecera ---");
  let end: number = 1;
  while (end < lines.length && lines[end].trim() != "---") end = end + 1;
  if (end >= lines.length) return err<Skill>("la cabecera no se cierra con ---");
  const header: string[] = lines.slice(1, end);
  const skill: Skill = new Skill();
  skill.name = headerValue(header, "name");
  if (validName(skill.name) == false) skill.name = fallback;
  if (validName(skill.name) == false) return err<Skill>("el nombre no vale (minúsculas, cifras y guiones)");
  skill.description = headerValue(header, "description");
  if (skill.description.length == 0) return err<Skill>("le falta description");
  skill.manual = headerValue(header, "disable-model-invocation") == "true";
  skill.body = lines.slice(end + 1).join("\n").trim();
  return ok(skill);
}
