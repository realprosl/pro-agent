// La herramienta "plugin": el modelo propone un plugin y la persona decide. Se pregunta
// siempre, también con --yes: un plugin es código nativo dentro de pro-agent, y podría
// saltarse los permisos. Pasos:
//
//   propose    valida, comprueba los tipos (etsc --check, que no ejecuta nada) y pregunta
//   answer     si acepta, compila y lo carga; si no, se le dice al modelo
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "estatic:fs";
import { shellQuote } from "../common";
import { spawnSync } from "estatic:child_process";
import { field, line } from "../views";
import { addEntry } from "./state";
import { finishTool, runToolShell } from "./agent";
import { offerChoice } from "./choice";
import { pluginProvidesAt } from "./registry";
import { aliases, buildMissing, buildOrder, draft, installedAt, originOf, settle, sources, validName } from "./plugin_install";

const author: string = "agente";      // en "origen", en vez de un repositorio
const maxCode: number = 200000;

let waiting: string = "";             // el nombre de lo que espera respuesta
let lastName: string = "";            // lo último que propuso, para poder corregirlo
let lastCode: string = "";

function fail(why: string): void {
  waiting = "";
  rmSync(draft(), { recursive: true });
  finishTool("error: " + why);
}

function readText(path: string): string {
  const data = readFileSync(path);
  return data.isOk() ? data.value() : "";
}

// La guía, o el código de un plugin: el último propuesto, uno instalado o uno de los que trae.
function show(what: string): string {
  if (what == "guide") return readText(sources() + "/docs/plugins.md");
  if (validName(what) == false) return "";
  if (what == lastName) return lastCode;
  for (const path of [installedAt(what) + "/src/plugin.ts", sources() + "/plugins/" + what + ".ts", sources() + "/plugins/tool_" + what + ".ts"]) {
    if (existsSync(path)) return readText(path);
  }
  return "";
}

// Caracteres que cambian el orden en que se ve el texto: el código no sería el que parece.
function disguised(code: string): boolean {
  for (const mark of ["\u202a", "\u202b", "\u202c", "\u202d", "\u202e", "\u2066", "\u2067", "\u2068", "\u2069"]) { if (code.includes(mark)) return true; }
  return false;
}

// De dónde importa: lo que más dice de qué puede hacer.
function imports(code: string): string {
  const out: string[] = [];
  for (const row of code.split("\n")) {
    const at: number = row.indexOf("from \"");
    if (at < 0) continue;
    const name: string = row.substring(at + 6).split("\"")[0];
    if (out.includes(name) == false) out.push(name);
  }
  return out.join(", ");
}

// Los errores de etsc citan líneas de cualquier fichero que se importe, también de fuera de
// la carpeta de trabajo: al modelo solo le llegan los de su fichero.
function ownErrors(output: string): string {
  const blocks: string[] = output.split("\n\n").filter((block: string): boolean => block.trim().length > 0);
  const own: string[] = blocks.filter((block: string): boolean => block.includes("--> plugin.ts:"));
  return own.length == 0 ? "no compila por un error en otro fichero de los que importa" : own.join("\n\n");
}

export function propose(payload: string): void {
  waiting = "";
  const wanted: string = field(payload, "show");
  if (wanted.length > 0) {
    const text: string = show(wanted);
    finishTool(text.length > 0 ? text : "error: no hay ningún plugin " + wanted);
    return;
  }
  const name: string = field(payload, "name");
  if (validName(name) == false) { finishTool("error: nombre no válido: minúsculas, dígitos y guiones"); return; }
  const missing: string = buildMissing();
  if (missing.length > 0) { finishTool("error: " + missing); return; }
  if (existsSync(installedAt(name)) && originOf(name) != author) { finishTool("error: ya hay un plugin " + name + " instalado que no es tuyo; usa otro nombre"); return; }
  let code: string = field(payload, "code");
  const whole: boolean = code.length > 0;
  if (code.length == 0) {
    const before: string = name == lastName ? lastCode : readText(installedAt(name) + "/src/plugin.ts");
    const parts: string[] = before.split(field(payload, "oldText"));
    if (before.length == 0) { finishTool("error: no hay nada que cambiar en " + name + ": manda code"); return; }
    if (parts.length != 2) { finishTool("error: oldText " + (parts.length < 2 ? "no está" : "está varias veces") + " en el código de " + name + " (show=" + name + " lo enseña)"); return; }
    code = parts.join(field(payload, "newText"));
  }
  if (code.length > maxCode) { finishTool("error: demasiado código"); return; }
  if (disguised(code)) { finishTool("error: el código lleva caracteres que cambian el sentido del texto"); return; }
  lastName = name;
  lastCode = code;
  rmSync(draft(), { recursive: true });
  mkdirSync(draft() + "/src", { recursive: true });
  if (writeFileSync(draft() + "/src/plugin.ts", code).isOk() == false) { fail("no se puede escribir en " + draft()); return; }
  runToolShell("cd " + shellQuote(draft() + "/src") + " && etsc plugin.ts --check --no-progress" + aliases(draft() + "/src"), 120, (status: number, output: string): void => {
    if (status != 0) { fail("no compila; corrígelo y vuelve a mandarlo (vale con oldText y newText)\n" + ownErrors(output)); return; }
    ask(name, code, whole);
  });
}

// Lo que se va a aceptar, entero: la llamada puede ser solo el último retoque de varios. Si
// actualiza uno, la diferencia con lo instalado.
function review(name: string, code: string, update: boolean): string {
  if (update == false) return line("title", "código de " + name) + line("add", code.trimEnd());
  const compared = spawnSync("diff", ["-U2", installedAt(name) + "/src/plugin.ts", draft() + "/src/plugin.ts"]);
  const rows: string[] = compared.stdout.trimEnd().split("\n").slice(2);
  return line("title", "cambios en " + name) + rows.map((row: string): string => {
    const kind: string = row.startsWith("+") ? "add" : row.startsWith("-") ? "del" : row.startsWith("@@") ? "dim" : "plain";
    return line(kind, kind == "dim" ? "…" : row.substring(1));
  }).join("");
}

function ask(name: string, code: string, whole: boolean): void {
  waiting = name;
  const update: boolean = existsSync(installedAt(name));
  // Si es nuevo y lo ha mandado entero, ya se ve en la llamada.
  if (update || whole == false) addEntry("review", review(name, code, update));
  addEntry("info", `El agente propone el plugin ${name}. Arriba está ${update ? "lo que cambia" : "su código"} (ctrl+o lo enseña entero).\nTambién en ${draft()}/src/plugin.ts. Importa: ${imports(code)}`);
  offerChoice("¿Compilar e instalar " + name + "?", [
    { label: "No", command: "/plugin reject", detail: "se lo dice al agente" },
    { label: update ? "Actualizar" : "Instalar", command: "/plugin accept", detail: "es código nativo: podrá hacer todo lo que puedes hacer tú" }
  ], "No", "/plugin reject");
}

// Devuelve false si no es la respuesta a una propuesta.
export function answerProposal(answer: string): boolean {
  if (waiting.length == 0 || (answer != "accept" && answer != "reject")) return false;
  const name: string = waiting;
  waiting = "";
  if (answer == "reject") {
    rmSync(draft(), { recursive: true });
    finishTool("el usuario no ha querido instalarlo. Pregúntale qué quiere cambiar; no lo vuelvas a proponer igual");
    return true;
  }
  runToolShell(buildOrder(draft() + "/src", "plugin.ts"), 900, (status: number, output: string): void => {
    if (status != 0 || existsSync(draft() + "/plugin.so") == false) { fail("no compila\n" + output.trim()); return; }
    const added = settle(name, author);
    if (added.isOk() == false) { fail("compila pero no carga, y se ha dejado como estaba: " + added.error()); return; }
    finishTool("instalado y cargado; ofrece " + pluginProvidesAt(installedAt(name) + "/plugin.so"));
  });
  return true;
}
