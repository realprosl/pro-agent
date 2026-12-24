// Las reglas: "bash(git status:*)" (esa orden con lo que siga), "bash(npm test)" (justo
// esa), "edit(src/**)" (esas rutas) o "write" (toda la herramienta).
import { Command, Script, parseScript, candidates, hides, isNumber } from "./shell";

export class Rule {
  kind: string; tool: string; pattern: string; origin: string;       // kind: allow | ask | deny
  constructor() { this.kind = ""; this.tool = ""; this.pattern = ""; this.origin = ""; }
}

export function parseRule(kind: string, text: string, origin: string): Result<Rule, string> {
  const rule: Rule = new Rule();
  rule.kind = kind;
  rule.origin = origin;
  const open: number = text.indexOf("(");
  rule.tool = open < 0 ? text.trim() : text.substring(0, open).trim();
  if (rule.tool.length == 0 || rule.tool.includes(" ")) return err<Rule>("regla no válida: " + text);
  if (open >= 0) {
    if (text.endsWith(")") == false) return err<Rule>("a la regla le falta el paréntesis final: " + text);
    rule.pattern = text.substring(open + 1, text.length - 1).trim();
    if (rule.pattern == "*") rule.pattern = "";
  }
  return ok(rule);
}

export function ruleText(rule: Rule): string { return rule.tool + (rule.pattern.length > 0 ? "(" + rule.pattern + ")" : ""); }

// ¿Encajan las palabras con el patrón? ":*" al final admite más.
export function wordsMatch(pattern: string, words: string[]): boolean {
  if (pattern.length == 0) return true;
  const open: boolean = pattern.endsWith(":*");
  const parsed: Script = parseScript(open ? pattern.substring(0, pattern.length - 2) : pattern);
  if (parsed.complex || parsed.commands.length != 1) return false;
  const wanted: string[] = parsed.commands[0].words;
  if (words.length < wanted.length || (open == false && words.length != wanted.length)) return false;
  for (let i = 0; i < wanted.length; i++) { if (wanted[i] != words[i]) return false; }
  return true;
}

// * y ? no cruzan carpetas; ** sí.
function glob(pattern: string, text: string): boolean {
  if (pattern.length == 0) return text.length == 0;
  if (pattern.startsWith("**/")) {
    if (glob(pattern.substring(3), text)) return true;
    const slash: number = text.indexOf("/");
    return slash >= 0 && glob(pattern, text.substring(slash + 1));
  }
  if (pattern.startsWith("**")) {
    for (let i = 0; i <= text.length; i++) { if (glob(pattern.substring(2), text.substring(i))) return true; }
    return false;
  }
  if (pattern.startsWith("*")) {
    for (let i = 0; i <= text.length; i++) {
      if (glob(pattern.substring(1), text.substring(i))) return true;
      if (text.charAt(i) == "/") return false;
    }
    return false;
  }
  if (text.length == 0) return false;
  if (pattern.charAt(0) != text.charAt(0) && (pattern.charAt(0) != "?" || text.charAt(0) == "/")) return false;
  return glob(pattern.substring(1), text.substring(1));
}

// Como .gitignore: sin "/" vale en cualquier carpeta, y una carpeta incluye lo de dentro.
export function pathMatches(pattern: string, path: string): boolean {
  if (pattern.length == 0) return true;
  let wanted: string = pattern.startsWith("./") ? pattern.substring(2) : pattern;
  if (wanted.endsWith("/")) wanted = wanted.substring(0, wanted.length - 1);
  if (wanted.includes("/") == false) wanted = "**/" + wanted;
  return glob(wanted, path) || glob(wanted + "/**", path);
}

// Solo transforman lo que les llega de otra orden: no leen ficheros ni escriben.
function isFilter(command: Command): boolean {
  const name: string = command.words[0];
  if (name == "echo" || name == "pwd" || name == "true") return true;
  if (command.piped == false) return false;
  const flags: string = name == "head" || name == "tail" ? "nc0123456789" : name == "wc" ? "lwcm" : name == "sort" ? "rnuVfh" : name == "uniq" ? "cdiu" : name == "cat" ? "n" : name == "grep" ? "invocEFwx0123456789ABC" : "";
  if (flags.length == 0) return false;
  let plain: number = 0;
  for (const word of command.words.slice(1)) {
    if (word.startsWith("-") == false) { if (isNumber(word) == false) plain = plain + 1; continue; }
    for (let i = 1; i < word.length; i++) { if (flags.includes(word.charAt(i)) == false) return false; }
  }
  return plain <= (name == "grep" ? 1 : 0);
}

export function isAllowed(command: Command, rules: Rule[]): boolean {
  return isFilter(command) || rules.some((r: Rule): boolean => r.kind == "allow" && r.tool == "bash" && wordsMatch(r.pattern, command.words));
}

// La primera regla de ese tipo que toca alguna de las órdenes, aunque vaya detrás de sudo o env.
export function firstMatch(kind: string, script: Script, rules: Rule[]): string {
  for (const command of script.commands) {
    for (const rule of rules) {
      if (rule.kind != kind || rule.tool != "bash") continue;
      if (wordsMatch(rule.pattern, command.words) || candidates(command.words).some((words: string[]): boolean => wordsMatch(rule.pattern, words))) return ruleText(rule);
    }
  }
  return "";
}

export function unclear(script: Script): boolean {
  return script.complex || script.commands.some((c: Command): boolean => hides(c.words));
}

// Un borrado recursivo de algo que no se recupera: la carpeta personal, la raíz, el proyecto…
export function dangerousRemoval(script: Script, root: string, home: string): string {
  const all: string[][] = [];
  for (const command of script.commands) { for (const words of candidates(command.words)) all.push(words); }
  for (const words of all) {
    if (words[0] != "rm") continue;
    const recursive: boolean = words.some((w: string): boolean => w == "--recursive" || (w.startsWith("-") && w.startsWith("--") == false && (w.includes("r") || w.includes("R"))));
    if (recursive == false) continue;
    for (const raw of words.slice(1)) {
      if (raw.startsWith("-")) continue;
      let target: string = raw;
      while (target.endsWith("/*") || (target.endsWith("/") && target.length > 1)) target = target.substring(0, target.length - (target.endsWith("*") ? 2 : 1));
      const plain: string[] = ["", "/", "~", "$HOME", "${HOME}", "*", ".", "..", home];
      const above: boolean = target.startsWith("/") && ((root + "/").startsWith(target + "/") || target.lastIndexOf("/") == 0);
      if (plain.includes(target) || target.startsWith("../") || above) return raw;
    }
  }
  return "";
}

// Programas que hacen cualquier cosa según sus argumentos: solo se recuerda la orden exacta.
const anything: string[] = ["rm", "mv", "dd", "chmod", "chown", "sh", "bash", "zsh", "dash", "fish", "python", "python3", "node", "deno", "perl", "ruby", "php", "lua", "awk", "sed", "find", "ssh", "scp", "curl", "wget", "tee", "kill", "pkill"];
const withSubcommands: string[] = ["git", "npm", "pnpm", "yarn", "bun", "cargo", "go", "docker", "kubectl", "gh", "pip", "uv", "etsc", "systemctl", "brew", "apt"];

function quote(word: string): string {
  for (let i = 0; i < word.length; i++) {
    const c: number = word.charCodeAt(i);
    const plain: boolean = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c >= 128 || "_./:=@%+,-".includes(word.charAt(i));
    if (plain == false) return "'" + word.replaceAll("'", "'\\''") + "'";
  }
  return word.length == 0 ? "''" : word;
}

// La regla que permitiría esta orden y las parecidas; "" si no se puede escribir.
export function ruleFor(words: string[]): string {
  const name: string = words[0];
  if (words.some((w: string): boolean => w.includes("\n"))) return "";
  const exact: string = "bash(" + words.map((w: string): string => quote(w)).join(" ") + ")";
  if (anything.includes(candidates(words)[0][0]) || candidates(words).length > 1 || hides(words)) return exact;
  if (withSubcommands.includes(name) == false) return "bash(" + quote(name) + ":*)";
  if (words.length < 2 || words[1].startsWith("-")) return exact;
  const size: number = words[1] == "run" && words.length > 2 ? 3 : 2;
  return "bash(" + words.slice(0, size).map((w: string): string => quote(w)).join(" ") + ":*)";
}
