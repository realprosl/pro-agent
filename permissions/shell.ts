// Lee una orden de shell lo justo para saber qué programas ejecuta. Ante la duda la
// marca como compleja: entonces nunca se permite sola.

export class Command {
  words: string[]; piped: boolean;        // piped: lee de otra orden
  constructor() { this.words = []; this.piped = false; }
}
export class Script {
  commands: Command[]; complex: boolean;
  constructor() { this.commands = []; this.complex = false; }
}

const keywords: string[] = ["if", "then", "else", "elif", "fi", "for", "while", "until", "do", "done", "case", "esac", "select", "function", "coproc", "time", "!", "[[", "eval", "exec", "source", ".", "trap", "alias", "builtin", "command"];

function isName(text: string): boolean {
  if (text.length == 0) return false;
  for (let i = 0; i < text.length; i++) {
    const c: number = text.charCodeAt(i);
    const letter: boolean = (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c == 95;
    if (letter == false && (i == 0 || c < 48 || c > 57)) return false;
  }
  return true;
}

export function isNumber(text: string): boolean {
  for (let i = 0; i < text.length; i++) { if (text.charCodeAt(i) < 48 || text.charCodeAt(i) > 57) return false; }
  return text.length > 0;
}

// Lo que se lleva leído.
class Reader {
  script: Script; current: Command; word: string;
  open: boolean;        // hay una palabra empezada (puede estar vacía: "")
  pattern: boolean;     // con * ? [ sin comillas
  constructor() { this.script = new Script(); this.current = new Command(); this.word = ""; this.open = false; this.pattern = false; }

  endWord(): void {
    if (this.open == false) return;
    const word: string = this.word;
    const assigns: boolean = word.includes("=") && isName(word.substring(0, word.indexOf("=")));
    if (this.current.words.length == 0 && (this.pattern || assigns || keywords.includes(word))) this.script.complex = true;
    this.current.words.push(word);
    this.word = "";
    this.open = false;
    this.pattern = false;
  }
  endCommand(piped: boolean): void {
    this.endWord();
    if (this.current.words.length > 0) this.script.commands.push(this.current);
    this.current = new Command();
    this.current.piped = piped;
  }
}

export function parseScript(text: string): Script {
  let r: Reader = new Reader();
  let i: number = 0;
  while (i < text.length) {
    const c: string = text.charAt(i);
    const next: string = text.charAt(i + 1);
    if (c == " " || c == "\t") { r.endWord(); i = i + 1; continue; }
    if (c == "\n" || c == ";") { r.endCommand(false); i = i + 1; continue; }
    if (c == "&" && next == ">") { r.script.complex = true; i = i + 2; continue; }
    if (c == "&") { r.endCommand(false); i = i + (next == "&" ? 2 : 1); continue; }
    if (c == "|") { r.endCommand(next != "|"); i = i + (next == "|" || next == "&" ? 2 : 1); continue; }
    if (c == "'") {
      const end: number = text.indexOf("'", i + 1);
      if (end < 0) { r.script.complex = true; break; }
      r.word = r.word + text.substring(i + 1, end);
      r.open = true;
      i = end + 1;
      continue;
    }
    if (c == "\"") {
      r.open = true;
      i = i + 1;
      while (i < text.length && text.charAt(i) != "\"") {
        const q: string = text.charAt(i);
        if (q == "$" || q == "`") r.script.complex = true;
        if (q == "\\" && "$`\"\\".includes(text.charAt(i + 1)) && i + 1 < text.length) i = i + 1;
        r.word = r.word + text.charAt(i);
        i = i + 1;
      }
      if (i >= text.length) r.script.complex = true;
      i = i + 1;
      continue;
    }
    if (c == "\\") {
      if (i + 1 >= text.length || next == "\n") r.script.complex = true;
      r.word = r.word + next;
      r.open = true;
      i = i + 2;
      continue;
    }
    if (c == ">") {
      // Solo se entienden las redirecciones que no escriben ficheros: 2>&1 y a /dev/null.
      if (isNumber(r.word)) { r.word = ""; r.open = false; }
      r.endWord();
      let at: number = i + 1;
      if (text.charAt(at) == ">") at = at + 1;
      const copy: boolean = text.charAt(at) == "&";
      if (copy) at = at + 1;
      while (text.charAt(at) == " ") at = at + 1;
      let end: number = at;
      while (end < text.length && " \t\n;&|<>()".includes(text.charAt(end)) == false) end = end + 1;
      const target: string = text.substring(at, end);
      if ((copy && isNumber(target)) == false && (copy == false && target == "/dev/null") == false) r.script.complex = true;
      i = Math.max(end, i + 1);
      continue;
    }
    if (c == "$" || c == "`" || c == "<" || c == "(" || c == ")" || c == "{" || c == "}" || (c == "#" && r.open == false) || text.charCodeAt(i) < 32) r.script.complex = true;
    if (c == "*" || c == "?" || c == "[") r.pattern = true;
    r.word = r.word + c;
    r.open = true;
    i = i + 1;
  }
  r.endCommand(false);
  return r.script;
}

const wrappers: string[] = ["sudo", "doas", "env", "nohup", "nice", "ionice", "setsid", "stdbuf", "timeout", "time", "xargs", "command", "exec", "builtin", "watch"];

function baseName(path: string): string { return path.substring(path.lastIndexOf("/") + 1); }

// Lo que puede estar ejecutando de verdad, con el programa sin su ruta. Detrás de sudo,
// env, timeout… puede ser cualquiera de las palabras: "sudo -u root rm".
export function candidates(words: string[]): string[][] {
  const out: string[][] = [];
  const wrapped: boolean = wrappers.includes(baseName(words[0])) || words[0].includes("=");
  for (let i = 0; i < (wrapped ? words.length : 1); i++) out.push([baseName(words[i]), ...words.slice(i + 1)]);
  return out;
}

const shells: string[] = ["sh", "bash", "zsh", "dash", "ksh", "fish", "eval"];

// ¿Ejecuta algo que no se ve en sus palabras? sh -c "…", find -exec, xargs…
export function hides(words: string[]): boolean {
  return candidates(words).some((real: string[]): boolean => shells.includes(real[0]) || real[0] == "xargs"
    || (real[0] == "find" && real.some((w: string): boolean => w.startsWith("-exec") || w.startsWith("-ok") || w == "-delete")));
}
