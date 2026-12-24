// El historial: busca en todas las sesiones, las enseña y las retoma. Servicios:
//
//   hook:session.record      apunta cada registro según se guarda en la sesión
//   command:history          /history: las de este proyecto; con palabras, busca en todas; usage, lo gastado
//   api:sessions             lo mismo para otros programas; las de este proyecto, o todas con all=1
//   boot:history             mete las que falten (worker:history-import, event:history-import)
//
// Va en ~/.pro-agent/history.db (history/store.ts), solo para su dueño y con las claves tapadas.
import { existsSync, rmSync } from "estatic:fs";
import process from "estatic:process";
import { Database, Row, Value } from "sqlite/sqlite";
import { charStart, option, parseTranscript, record } from "../common";
import { line } from "../views";
import { realPath } from "../paths";
import { Session, addRecord, folderPath, matchOf, sessionFor, sessionsFolder, store } from "../history/store";
import { sessionsApi } from "../history/api";
import { Asked } from "../api/reply";
import { importSessions } from "../history/import";

let root: string = ".";
let current: rc<Session>[] = [];
// Lo que llevaba el contador de tokens: al compactar sigue en otra sesión.
let lastInput: number = 0;
let lastOutput: number = 0;
let told: boolean = false;

@dlexport("plugin_info") function info(): string {
  return "history\nhook:session.record,command:history,boot:history,worker:history-import,event:history-import,api:sessions\ncommand:history: busca y retoma sesiones";
}

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  root = realPath(option(options, "tool_root", "."));
  return ok("");
}

function note(path: string, role: string, content: string): Result<string> {
  const made = store();
  if (made.isOk() == false) return err<string>(made.error());
  const db: Database = made.value();
  if (current.length == 0 || current[0].file != path) {
    const found = sessionFor(db, path, root);
    if (found.isOk() == false) return err<string>(found.error());
    current = [found.value()];
  }
  const session: rc<Session> = current[0];
  const done = addRecord(db, session, role, content, Date.now(), lastInput, lastOutput);
  if (done.isOk() == false) { current = []; return err<string>("historial: " + done.error()); }
  if (session.rawInput >= 0) { lastInput = session.rawInput; lastOutput = session.rawOutput; }
  return ok("pass");
}

// Un fallo se dice una vez: habría uno por registro.
function noteOnce(path: string, role: string, content: string): Result<string> {
  const done = note(path, role, content);
  if (done.isOk()) { told = false; return done; }
  if (told) return ok("pass");
  told = true;
  return done;
}

// --- La orden ---

const usage: string = "/history                 las sesiones de este proyecto\n/history all             las de todos\n/history <palabras>      busca en todas: lo que escribiste, lo que contestó y lo que salió al ejecutar\n/history usage           lo gastado en los últimos 30 días";
// La fecha, en la hora de este equipo.
const when: string = "strftime('%d/%m/%Y %H:%M', updated / 1000, 'unixepoch', 'localtime') AS day";
const mine: string = "SELECT id, title, folder, path, input, output, " + when + " FROM session";

function folderHere(): string { return root.replaceAll("/", "_"); }
function short(path: string): string { const home: string = process.env["HOME"] ?? ""; return home.length > 1 && (path == home || path.startsWith(home + "/")) ? "~" + path.substring(home.length) : path; }
function placeOf(row: Row): string { return row.getText("path").length > 0 ? short(row.getText("path")) : folderPath(row.getText("folder")); }
function tokens(n: number): string { return n < 1000 ? numberToString(n) : n < 1000000 ? numberToString(Math.round(n / 1000)) + "k" : numberToString(Math.round(n / 100000) / 10) + "M"; }
function flat(text: string): string { return text.split("\n").map((row: string): string => row.trim()).join(" "); }

function pick(title: string, options: string[][]): string { return "choose\n" + title + "\n" + options.map((o: string[]): string => record("option", o.join("\n"))).join(""); }

function listed(db: Database, everywhere: boolean): Result<string> {
  const here: Value[] = [folderHere()];
  const rows = everywhere ? db.all(mine + " WHERE title != '' ORDER BY updated DESC LIMIT 100") : db.all(mine + " WHERE title != '' AND folder = ? ORDER BY updated DESC LIMIT 100", here);
  if (rows.isOk() == false) return err<string>(rows.error());
  const options: string[][] = rows.value().map((row: Row): string[] => [row.getText("title"), `/history open ${row.getNumber("id")}`, row.getText("day") + (everywhere ? " · " + placeOf(row) : ` · ↑${tokens(row.getNumber("input"))} ↓${tokens(row.getNumber("output"))}`)]);
  if (everywhere == false) options.push(["De todos los proyectos…", "/history all", "para buscar: /history <palabras>"]);
  return options.length == 0 ? ok("done\nAún no hay ninguna sesión.") : ok(pick(everywhere ? "Sesiones de todos los proyectos" : "Sesiones de este proyecto", options));
}

function search(db: Database, text: string): Result<string> {
  const match: string = matchOf(text);
  if (match.length == 0) return err<string>("escribe alguna palabra");
  const rows = db.all("SELECT session.id AS id, title, folder, path, " + when + ", snippet(search, 0, '«', '»', '…', 12) AS bit FROM search JOIN record ON record.id = search.rowid JOIN session ON session.id = record.session WHERE search MATCH ? ORDER BY rank LIMIT 300", [match]);
  if (rows.isOk() == false) return err<string>(rows.error());
  const seen: number[] = [];
  const options: string[][] = [];
  for (const row of rows.value()) {
    const id: number = row.getNumber("id");
    if (seen.includes(id) || seen.length >= 40) continue;
    seen.push(id);
    options.push([flat(row.getText("bit")), `/history open ${id}`, row.getText("day") + " · " + placeOf(row) + " · " + row.getText("title")]);
  }
  return options.length == 0 ? ok("done\nNo sale «" + text + "» en ninguna sesión.") : ok(pick("Dónde sale «" + text + "»", options));
}

function oneOf(db: Database, id: string): Result<Row> {
  const rows = db.first(mine.replace("SELECT id,", "SELECT id, file,") + " WHERE id = CAST(? AS INTEGER)", [id]);
  if (rows.isOk() == false) return err<Row>(rows.error());
  return rows.value().length == 0 ? err<Row>("no hay ninguna sesión " + id) : ok<Row>(rows.value()[0]);
}

function opened(row: Row, session: string): Result<string> {
  const id: number = row.getNumber("id");
  const options: string[][] = [];
  if (row.getText("file") == session) options.push(["Es la de ahora", "/history show " + numberToString(id), "verla entera"]);
  else if (row.getText("folder") != folderHere()) options.push(["Verla", `/history show ${id}`, "para seguirla, abre pro-agent en " + placeOf(row)]);
  else { options.push(["Seguirla", `/history resume ${id}`, "deja la de ahora, que queda guardada"]); options.push(["Verla", `/history show ${id}`, ""]); }
  if (row.getText("file") != session) options.push(["Borrarla…", `/history delete ${id}`, ""]);
  return ok(pick(row.getText("title") + " · " + row.getText("day"), options));
}

const maxShown: number = 30000;
function shown(db: Database, row: Row): Result<string> {
  const rows = db.all("SELECT role, name, text FROM record WHERE session = ? ORDER BY id", [row.getNumber("id")]);
  if (rows.isOk() == false) return err<string>(rows.error());
  const text: string = rows.value().map((r: Row): string => {
    const role: string = r.getText("role");
    const body: string = r.getText("text");
    if (role == "user") return "› " + body;
    if (role == "assistant") return body;
    if (role == "call") return "● " + r.getText("name") + " " + flat(body).substring(0, charStart(flat(body), 200));
    if (role == "tool") { const all: string[] = body.trimEnd().split("\n"); return all.slice(0, 6).map((one: string): string => "  │ " + one).join("\n") + (all.length > 6 ? `\n  │ … ${all.length - 6} líneas más` : ""); }
    return "▣ " + r.getText("name");
  }).join("\n");
  const head: string = row.getText("title") + "\n  " + row.getText("day") + " · " + placeOf(row) + "\n";
  return ok("done\n" + head + (text.length <= maxShown ? text : "  … (el principio no cabe)\n" + text.substring(charStart(text, text.length - maxShown))));
}

function spentIn(db: Database): Result<string> {
  const rows = db.all("SELECT folder, max(path) AS path, count(*) AS n, sum(input) AS input, sum(output) AS output FROM session WHERE updated >= ? GROUP BY folder ORDER BY sum(input) + sum(output) DESC", [Date.now() - 30 * 86400000]);
  if (rows.isOk() == false) return err<string>(rows.error());
  let input: number = 0;
  let output: number = 0;
  for (const row of rows.value()) { input = input + row.getNumber("input"); output = output + row.getNumber("output"); }
  return ok(`done\nÚltimos 30 días: ↑${tokens(input)} ↓${tokens(output)}\n` + rows.value().map((row: Row): string => `  ↑${tokens(row.getNumber("input"))} ↓${tokens(row.getNumber("output"))} · ${row.getNumber("n")} ${row.getNumber("n") == 1 ? "sesión" : "sesiones"} · ${placeOf(row)}`).join("\n"));
}

function removed(db: Database, row: Row): Result<string> {
  const path: string = row.getText("file");
  const gone = db.run("DELETE FROM session WHERE id = ?", [row.getNumber("id")]);
  if (gone.isOk() == false) return err<string>(gone.error());
  // Lo borrado se quita también del fichero de la base.
  db.exec("INSERT INTO search (search) VALUES ('optimize'); VACUUM; PRAGMA wal_checkpoint(TRUNCATE);");
  if (path.startsWith(sessionsFolder() + "/") && path.includes("/../") == false && existsSync(path)) rmSync(path);
  return ok("done\nBorrada: " + row.getText("title"));
}

function command(text: string, session: string): Result<string> {
  const made = store();
  if (made.isOk() == false) return err<string>(made.error());
  const db: Database = made.value();
  if (text.length == 0) return listed(db, false);
  if (text == "all") return listed(db, true);
  if (text == "help") return ok("done\n" + usage);
  if (text == "usage") return spentIn(db);
  const words: string[] = text.split(" ");
  const numbered: boolean = words.length > 1 && words[1].length > 0 && words[1].split("").every((c: string): boolean => c >= "0" && c <= "9");
  if (numbered == false || ["open", "show", "resume", "delete"].includes(words[0]) == false || words.length > 3) return search(db, text);
  const found = oneOf(db, words[1]);
  if (found.isOk() == false) return err<string>(found.error());
  const row: Row = found.value();
  if (words[0] == "open") return opened(row, session);
  if (words[0] == "show") return shown(db, row);
  if (row.getText("file") == session) return err<string>("es la sesión de ahora");
  if (words[0] == "resume") {
    if (row.getText("folder") != folderHere()) return err<string>("es de otro proyecto: abre pro-agent en " + placeOf(row));
    return existsSync(row.getText("file")) ? ok("do\n" + record("resume", row.getText("file"))) : err<string>("ya no está su fichero, " + row.getText("file"));
  }
  if (words.length == 3 && words[2] == "yes") return removed(db, row);
  return ok(pick("¿Borrar «" + row.getText("title") + "»? No se puede deshacer", [["No", `/history open ${words[1]}`, ""], ["Sí, borrarla", `/history delete ${words[1]} yes`, "del historial y su fichero"]]));
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "boot:history") return ok(record("start", "history-import\n"));
  if (service == "worker:history-import") {
    const done = importSessions(Date.now());
    if (done.isOk()) { print(numberToString(done.value())); return ok(""); }
    return err<string>(done.error());
  }
  if (service == "event:history-import") {
    if (payload.startsWith("line\n")) return ok(payload == "line\n0" ? "" : record("notice", "historial: " + payload.substring(5) + (payload == "line\n1" ? " sesión añadida" : " sesiones añadidas") + " (/history)"));
    return ok(payload.substring(5).trim().length > 0 ? record("error", payload.substring(5).trim()) : "");
  }
  if (service == "api:sessions") {
    const made = store();
    const asked: Asked = new Asked(payload);
    return made.isOk() ? ok(sessionsApi(made.value(), asked, asked.param("all") == "1" ? "" : folderHere())) : err<string>(made.error());
  }
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const values: string[] = parsed.value().contents;
  if (service == "hook:session.record") return values.length < 3 ? err<string>("faltan datos") : noteOnce(values[0], values[1], values[2]);
  if (service == "command:history") return command(values[0].trim(), values.length > 1 ? values[1] : "");
  return err<string>("servicio desconocido: " + service);
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  return ok(payload.split("\n").map((text: string, i: number): string => i == 0 || text.startsWith("› ") ? line("title", text) : text.startsWith("  ") ? line("dim", text) : line("plain", text)).join(""));
}
