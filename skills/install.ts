// Instalar y quitar skills: de un repositorio Git o de una carpeta.
import { readFileSync, existsSync, mkdirSync, renameSync, rmSync } from "estatic:fs";
import { basename, dirname } from "estatic:path";
import { spawnSync } from "estatic:child_process";
import { Request, words } from "../sources";
import { realPath, resolveInside } from "../paths";
import { Skill, parseSkill, validName, summary } from "./format";
import { userFolder, projectFolder } from "./store";

function lines(program: string, args: string[]): string[] {
  const r = spawnSync(program, args);
  return r.stdout.split("\n").filter((line: string): boolean => line.length > 0);
}

// Los ficheros que acompañan a una skill, con ruta relativa.
export function resources(folder: string): string[] {
  const out: string[] = [];
  for (const path of lines("find", [folder, "-name", ".git", "-prune", "-o", "-type", "f", "-print"])) {
    const name: string = path.substring(folder.length + 1);
    if (name != "SKILL.md") out.push(name);
  }
  out.sort();
  return out;
}

// Instala lo pedido desde `root`, una carpeta ya en disco. Devuelve qué ha pasado.
export function installFrom(root: string, request: Request): Result<string, string> {
  const real: string = realPath(root);
  if (real.length == 0) return err<string>("no existe " + root);
  let start: string = real;
  if (request.local == false && request.path.length > 0) {
    const inside = resolveInside(real, request.path);
    if (inside.isOk() == false) return err<string>(inside.error());
    start = inside.value();
    if (existsSync(start) == false) return err<string>("el repositorio no tiene " + request.path);
  }
  let files: string[] = [start + "/SKILL.md"];
  if (existsSync(files[0]) == false) files = lines("find", [start, "-maxdepth", "6", "(", "-name", ".git", "-o", "-name", "node_modules", ")", "-prune", "-o", "-type", "f", "-name", "SKILL.md", "-print"]);
  files.sort();

  const skills: Skill[] = [];
  const problems: string[] = [];
  for (const file of files) {
    const folder: string = dirname(file);
    const data = readFileSync(file);
    if (data.isOk() == false) continue;
    const repo: string = request.url.endsWith(".git") ? basename(request.url, ".git") : basename(request.url);
    const parsed = parseSkill(data.value(), folder == real && request.local == false ? repo : basename(folder));
    if (parsed.isOk() == false) { problems.push(basename(folder) + ": " + parsed.error()); continue; }
    const skill: Skill = parsed.value();
    skill.folder = folder;
    if (request.wanted.length == 0 || request.wanted == "*" || request.wanted == skill.name) skills.push(skill);
  }
  if (skills.length == 0) return err<string>((request.wanted.length > 0 && request.wanted != "*" ? "no hay ninguna skill " + request.wanted : "no hay ninguna skill válida") + (problems.length > 0 ? "\n" + problems.join("\n") : ""));
  if (skills.length > 1 && request.wanted.length == 0) {
    return ok("Hay " + numberToString(skills.length) + " skills. Repite la orden con el nombre de una, o con * para todas:\n" + skills.map((s: Skill): string => "· " + s.name + ": " + summary(s.description)).join("\n"));
  }

  const base: string = request.toProject ? projectFolder() : userFolder();
  const made = mkdirSync(base, { recursive: true });
  if (made.isOk() == false) return err<string>("no se puede crear " + base);
  const report: string[] = [];
  for (const skill of skills) {
    const target: string = base + "/" + skill.name;
    if (existsSync(target)) { report.push("· " + skill.name + ": ya está instalada; quítala antes con /skill remove " + skill.name); continue; }
    // Un enlace podría apuntar a cualquier fichero de la persona.
    if (lines("find", [skill.folder, "-type", "l"]).length > 0) { report.push("· " + skill.name + ": no se instala porque lleva enlaces simbólicos"); continue; }
    // Se copia aparte y se cambia el nombre al final: o está entera o no está.
    const draft: string = base + "/.nueva-" + skill.name;
    rmSync(draft, { recursive: true });
    const copied = spawnSync("cp", ["-R", skill.folder, draft]);
    rmSync(draft + "/.git", { recursive: true });
    const moved: boolean = copied.status == 0 && renameSync(draft, target).isOk();
    if (moved == false) { rmSync(draft, { recursive: true }); report.push("· " + skill.name + ": no se ha podido copiar"); continue; }
    const extra: string[] = resources(target);
    const scripts: string[] = extra.filter((name: string): boolean => name.startsWith("scripts/"));
    report.push("Instalada " + skill.name + " en " + target + "\n  " + summary(skill.description) + (scripts.length > 0 ? "\n  Lleva código: " + scripts.slice(0, 3).join(", ") + (scripts.length > 3 ? " y " + numberToString(scripts.length - 3) + " más" : "") + ". Revísalo: solo se ejecuta con bash, que pide permiso." : ""));
  }
  return ok(report.concat(problems.map((p: string): string => "· " + p)).join("\n"));
}

export function removeSkill(text: string): Result<string, string> {
  const parts: string[] = words(text).filter((word: string): boolean => word != "--project");
  if (parts.length != 1 || validName(parts[0]) == false) return err<string>("uso: /skill remove <nombre> [--project]");
  const folder: string = (text.includes("--project") ? projectFolder() : userFolder()) + "/" + parts[0];
  if (existsSync(folder) == false) return err<string>("no está en " + dirname(folder) + ": " + parts[0]);
  const gone = rmSync(folder, { recursive: true });
  if (gone.isOk() == false || existsSync(folder)) return err<string>("no se ha podido borrar " + folder);
  return ok("Quitada " + parts[0]);
}
