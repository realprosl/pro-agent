// Dónde están las skills. Manda la del proyecto sobre la del usuario y, en cada
// uno, la carpeta de pro-agent sobre la común con otros agentes.
import process from "estatic:process";
import { readFileSync, readdirSync, statSync, existsSync } from "estatic:fs";
import { Skill, parseSkill } from "./format";

let project: string = ".";

export function setProject(path: string): void { project = path; }
export function home(): string { return process.env["HOME"] ?? ""; }
export function userFolder(): string { return home() + "/.pro-agent/skills"; }
export function projectFolder(): string { return project + "/.agents/skills"; }

export class Found {
  skills: Skill[]; problems: string[];
  constructor() { this.skills = []; this.problems = []; }
}

export function scan(): Found {
  const found: Found = new Found();
  const folders: string[] = [project + "/.pro-agent/skills", projectFolder(), userFolder(), home() + "/.agents/skills"];
  const origins: string[] = ["proyecto", "proyecto", "usuario", "usuario"];
  const seen: string[] = [];
  const places: string[] = [];
  for (let i = 0; i < folders.length; i++) {
    // Trabajando en la carpeta personal, las del proyecto y las del usuario son las mismas.
    if (places.includes(folders[i])) continue;
    places.push(folders[i]);
    const listed = readdirSync(folders[i]);
    if (listed.isOk() == false) continue;
    const entries: string[] = listed.value();
    entries.sort();
    for (const entry of entries) {
      const folder: string = folders[i] + "/" + entry;
      if (entry.startsWith(".") || existsSync(folder + "/SKILL.md") == false) continue;
      const info = statSync(folder + "/SKILL.md");
      if (info.isOk() == false || info.value().size > 1000000) { found.problems.push(entry + ": SKILL.md demasiado grande"); continue; }
      const data = readFileSync(folder + "/SKILL.md");
      if (data.isOk() == false) { found.problems.push(entry + ": no se puede leer"); continue; }
      const parsed = parseSkill(data.value(), entry);
      if (parsed.isOk() == false) { found.problems.push(entry + ": " + parsed.error()); continue; }
      const skill: Skill = parsed.value();
      if (seen.includes(skill.name)) { found.problems.push(skill.name + ": tapada por otra con el mismo nombre (" + folder + ")"); continue; }
      seen.push(skill.name);
      skill.folder = folder;
      skill.origin = origins[i];
      found.skills.push(skill);
    }
  }
  return found;
}
