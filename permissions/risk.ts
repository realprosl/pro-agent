// El modo automático: qué tiene de delicado una orden, o "" para hacerla sin preguntar. Es para no preguntar
// de más, no una jaula: un programa del proyecto (npm test, make) puede hacer cualquier cosa.
import { Script, Command, parseScript, candidates } from "./shell";

const network: string[] = ["curl", "wget", "nc", "ncat", "netcat", "telnet", "ssh", "scp", "sftp", "rsync", "ftp", "gh", "aws", "gcloud", "az", "socat"];
const system: string[] = ["sudo", "doas", "su", "pkexec", "dd", "mkfs", "fdisk", "parted", "mount", "umount", "chown", "systemctl", "service", "launchctl", "crontab", "at", "shutdown", "reboot", "poweroff", "halt", "docker", "podman", "kubectl", "terraform", "apt", "apt-get", "dpkg", "snap", "flatpak", "dnf", "yum", "pacman", "brew", "eval", "iptables", "useradd", "passwd"];
const killers: string[] = ["kill", "pkill", "killall"];
const removers: string[] = ["rm", "unlink", "shred"];
const downloaders: string[] = ["npx", "pnpx", "bunx", "uvx", "pipx"];
const shells: string[] = ["sh", "bash", "zsh", "dash", "ksh", "fish"];
const interpreters: string[] = ["python", "python2", "python3", "node", "deno", "bun", "perl", "ruby", "php", "lua"];
const inline: string[] = ["-c", "-e", "-p", "-r", "-E", "-", "--eval", "--print", "eval"];
const keywords: string[] = ["if", "then", "else", "elif", "do", "while", "until", "!", "time", "command", "builtin", "exec", "case", "select", "function", "coproc"];
const writers: string[] = ["tee", "mv", "cp", "sed", "ln", "install", "patch", "truncate"];
const searchers: string[] = ["grep", "egrep", "rg", "ag", "sed", "awk", "jq"];
// Escribir aquí cambia lo que se ejecuta después, o lo que se permite.
const sensitive: string[] = [".git", ".pro-agent", ".husky", ".githooks", ".envrc", "tui.conf"];

/** La parte de una ruta que no conviene cambiar sin preguntar, o "". */
export function sensitivePart(path: string): string {
  for (const part of path.split("/")) { if (sensitive.includes(part)) return part; }
  return "";
}

function gitRisk(words: string[]): string {
  let at: number = 1;
  while (at < words.length && words[at].startsWith("-")) {
    if (words[at] == "-c" || words[at].startsWith("--config") || words[at].startsWith("--exec")) return "cambia la configuración de git";
    at = at + (words[at] == "-C" ? 2 : 1);
  }
  if (at >= words.length) return "";
  const sub: string = words[at];
  const rest: string[] = words.slice(at + 1);
  const has = (one: string): boolean => rest.includes(one);
  if (["push", "remote", "config", "submodule", "daemon", "send-email", "clone", "credential"].includes(sub)) return `git ${sub} sale del proyecto o cambia git`;
  if (["clean", "restore", "rebase", "filter-branch", "filter-repo", "reflog", "gc", "update-ref", "replace"].includes(sub)) return `git ${sub} puede perder cambios`;
  if (sub == "reset" && (has("--hard") || has("--merge") || has("--keep"))) return "git reset puede perder cambios";
  if ((sub == "checkout" || sub == "switch") && (has("--") || has(".") || has("-f") || has("--force") || has("--discard-changes"))) return `git ${sub} puede perder cambios`;
  if (sub == "stash" && (has("drop") || has("clear"))) return "git stash puede perder cambios";
  if ((sub == "branch" || sub == "tag") && rest.some((w: string): boolean => w == "-D" || w == "-d" || w == "--delete" || w == "-f" || w == "--force")) return `git ${sub} borra o mueve`;
  return "";
}

function packageRisk(name: string, words: string[]): string {
  const plain: string[] = words.slice(1).filter((w: string): boolean => w.startsWith("-") == false);
  const sub: string = plain.length > 0 ? plain[0] : "";
  if (["npm", "pnpm", "yarn", "bun"].includes(name)) {
    const risky: boolean = ["i", "install", "ci", "add", "update", "upgrade", "publish", "login", "exec", "x", "dlx", "create", "init", "link", "config", "token"].includes(sub);
    return risky || (name == "yarn" && sub.length == 0) ? `${name} ${sub} descarga o publica` : "";
  }
  if (["pip", "pip3", "uv", "poetry", "gem", "composer"].includes(name)) return ["install", "add", "sync", "publish", "push", "require", "update", "tool", "run"].includes(sub) ? `${name} ${sub} descarga o publica` : "";
  if (name == "cargo") return ["install", "publish", "login", "yank"].includes(sub) ? `cargo ${sub} descarga o publica` : "";
  if (name == "go") return ["install", "get", "generate"].includes(sub) ? `go ${sub} descarga o ejecuta` : "";
  if (name == "etsc") return ["install", "update"].includes(sub) ? `etsc ${sub} descarga` : "";
  return "";
}

function programRisk(words: string[]): string {
  const name: string = words[0];
  if (name.startsWith("$") || name.length == 0) return "no se ve qué ejecuta";
  if (network.includes(name)) return `${name} usa la red`;
  if (system.includes(name) || name.startsWith("mkfs.")) return `${name} cambia el equipo`;
  if (killers.includes(name)) return `${name} para procesos`;
  if (removers.includes(name)) return "borra ficheros";
  if (downloaders.includes(name)) return `${name} descarga y ejecuta`;
  if (name == "git") return gitRisk(words);
  if (shells.includes(name)) return words.length < 2 || words.slice(1).some((w: string): boolean => w.startsWith("-") && w.startsWith("--") == false && (w.includes("c") || w.includes("s"))) || words[1] == "-" ? "ejecuta código suelto" : "";
  if (interpreters.includes(name) && (words.length < 2 || words.slice(1).some((w: string): boolean => inline.includes(w)))) return "ejecuta código suelto";
  if (interpreters.includes(name) && words.length > 2 && words[1] == "-m") return packageRisk(words[2], words.slice(2));
  if (name == "printenv" || (name == "env" && words.length == 1) || ((name == "export" || name == "declare" || name == "set") && (words.length == 1 || words[1] == "-p"))) return "enseña las variables del entorno";
  if (name == "find") {
    if (words.includes("-delete")) return "borra ficheros";
    const at: number = words.findIndex((w: string): boolean => w.startsWith("-exec") || w.startsWith("-ok"));
    return at >= 0 && at + 1 < words.length ? firstRisk(candidates(words.slice(at + 1))) : "";
  }
  return packageRisk(name, words);
}

// Sin find dentro de find: ya no hay más vueltas que dar.
function firstRisk(all: string[][]): string {
  for (const words of all) {
    const name: string = words[0];
    if (network.includes(name) || system.includes(name) || killers.includes(name) || removers.includes(name) || downloaders.includes(name) || shells.includes(name) || interpreters.includes(name) || name == "find" || name == "git") return `find ejecuta ${name}`;
  }
  return "";
}

// ¿Una ruta que no está en el proyecto ni en sitios inofensivos?
export function isOutside(word: string, root: string, home: string): boolean {
  let path: string = word;
  if (path == "~" || path.startsWith("~/")) path = home + path.substring(1);
  else if (path.startsWith("~")) return true;
  path = path.replaceAll("${HOME}", home).replaceAll("$HOME", home);
  const absolute: boolean = path.startsWith("/");
  const parts: string[] = [];
  let above: number = 0;
  for (const part of path.split("/")) {
    if (part.length == 0 || part == ".") continue;
    if (part != "..") { parts.push(part); continue; }
    if (parts.length > 0) parts.pop(); else above = above + 1;
  }
  if (absolute == false) return above > 0;
  const real: string = "/" + parts.join("/");
  if (real == root || real.startsWith(root + "/")) return false;
  if (["/dev/null", "/dev/stdin", "/dev/stdout", "/dev/stderr", "/tmp"].includes(real)) return false;
  return ["/tmp/", "/usr/", "/bin/", "/lib/"].some((start: string): boolean => real.startsWith(start)) == false;
}

// Una orden con $(…), if, for, redirecciones… no se entiende entera: se parte por todo lo que separa y se mira cada trozo.
function pieces(text: string): Script {
  let flat: string = text;
  for (const mark of ["$(", "<(", ">(", "`", "(", ")", "{", "}"]) flat = flat.replaceAll(mark, ";");
  // Lo que va entre comillas dobles también se ejecuta si lleva $(…).
  return parseScript(flat.replaceAll("\"", " ").replaceAll("'", " ").replaceAll("\\", "").replaceAll(">", " ").replaceAll("<", " ").replaceAll("#", " "));
}

function unwrap(words: string[]): string[] {
  let at: number = 0;
  while (at < words.length && (keywords.includes(words[at]) || (words[at].includes("=") && words[at].startsWith("-") == false && words[at].startsWith("=") == false))) at = at + 1;
  return words.slice(at);
}

function usesSecret(text: string): boolean {
  return text.split("$").slice(1).some((after: string): boolean => {
    let end: number = after.startsWith("{") ? 1 : 0;
    while (end < after.length && "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_".includes(after.charAt(end))) end = end + 1;
    const name: string = after.substring(0, end).toUpperCase();
    return ["KEY", "TOKEN", "SECRET", "PASS"].some((part: string): boolean => name.includes(part));
  });
}

/** Por qué hay que preguntar por esta orden, o "" si no hace falta. */
export function riskOf(text: string, root: string, home: string): string {
  const script: Script = parseScript(text);
  if (usesSecret(text)) return "usa una clave del entorno";
  const loose: Command[] = script.complex ? pieces(text).commands : [];
  const commands: Command[] = [...script.commands, ...loose];
  if (commands.length == 0) return "no se entiende la orden";
  if (text.includes("<<") && commands.some((c: Command): boolean => candidates(unwrap(c.words).length == 0 ? c.words : unwrap(c.words)).some((w: string[]): boolean => interpreters.includes(w[0]) || shells.includes(w[0])))) return "ejecuta código suelto";
  let writes: boolean = script.complex && text.includes(">");
  let named: string = "";
  for (const command of commands) {
    const words: string[] = unwrap(command.words);
    if (words.length == 0) continue;
    for (const one of candidates(words)) {
      const why: string = programRisk(one);
      if (why.length > 0) return why;
      if (writers.includes(one[0])) writes = true;
    }
    // Lo que se busca no es una ruta, aunque empiece por "/".
    const pattern: number = searchers.includes(words[0]) ? words.findIndex((w: string, i: number): boolean => i > 0 && w.startsWith("-") == false) : -1;
    for (let i = 1; i < words.length; i++) {
      if (i == pattern) continue;
      const word: string = words[i].startsWith("-") && words[i].includes("=") ? words[i].substring(words[i].indexOf("=") + 1) : words[i];
      if (isOutside(word, root, home)) return `${word} está fuera del proyecto`;
      if (named.length == 0) named = sensitivePart(word);
    }
  }
  // En lo que no se entiende entero, cualquier mención de algo delicado.
  if (script.complex) {
    for (const command of loose) { for (const word of command.words) { if (network.includes(word) || (system.includes(word) && word.length > 2) || removers.includes(word)) return `puede que ejecute ${word}`; } }
  }
  return named.length > 0 && writes ? `cambia ${named}` : "";
}
