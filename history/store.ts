// El historial: ~/.pro-agent/history.db, con las sesiones de todos los proyectos. Lo usan todos los pro-agent
// abiertos a la vez. Los .log de ~/.pro-agent/sessions siguen siendo los que se recuperan: esto es para buscar.
import process from "estatic:process";
import { spawnSync } from "estatic:child_process";
import { existsSync } from "estatic:fs";
import { parseInt } from "estatic:number";
import { Database, Row, Value, open } from "sqlite/sqlite";
import { cover, environmentSecrets, secretsIn } from "../guard/secrets";
import { storedValues } from "../keys";
import { record } from "../common";

export function home(): string { return process.env["HOME"] ?? ""; }
export function sessionsFolder(): string { return home() + "/.pro-agent/sessions"; }
function file(): string { return home() + "/.pro-agent/history.db"; }

// `folder` es la carpeta de sesiones del proyecto (su ruta con "_"); `path`, la del proyecto si se sabe.
// `bytes` es lo que mide el .log: si no coincide, falta algo por importar. raw_* es lo último que dijo el
// contador, que sigue al compactar; input y output, lo gastado en esa sesión.
const schema: string = `
CREATE TABLE session (id INTEGER PRIMARY KEY, file TEXT NOT NULL UNIQUE, folder TEXT NOT NULL, path TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL DEFAULT '', started INTEGER NOT NULL, updated INTEGER NOT NULL, bytes INTEGER NOT NULL DEFAULT 0,
  input INTEGER NOT NULL DEFAULT 0, output INTEGER NOT NULL DEFAULT 0, raw_input INTEGER NOT NULL DEFAULT 0, raw_output INTEGER NOT NULL DEFAULT 0);
CREATE INDEX session_folder ON session (folder, updated);
CREATE TABLE record (id INTEGER PRIMARY KEY, session INTEGER NOT NULL REFERENCES session (id) ON DELETE CASCADE, at INTEGER NOT NULL,
  role TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', text TEXT NOT NULL);
CREATE INDEX record_session ON record (session, id);
CREATE VIRTUAL TABLE search USING fts5 (text, content = 'record', content_rowid = 'id', tokenize = 'unicode61 remove_diacritics 2');
CREATE TRIGGER record_added AFTER INSERT ON record BEGIN INSERT INTO search (rowid, text) VALUES (new.id, new.text); END;
CREATE TRIGGER record_removed AFTER DELETE ON record BEGIN INSERT INTO search (search, rowid, text) VALUES ('delete', old.id, old.text); END;
PRAGMA user_version = 1;`;

/** Cómo empieza una sesión que sigue a otra compactada (tui/state.ts). */
const summaryStart: string = "Resumen de la conversación anterior:\n";

const closedList: Database[] = [];
let opened: Database[] = closedList;
let secrets: string[] = [];

function prepare(db: Database): Result<boolean, string> {
  const wal = db.exec("PRAGMA journal_mode = WAL");
  if (wal.isOk() == false) return wal;
  const version = db.first("PRAGMA user_version");
  if (version.isOk() == false) return err<boolean, string>(version.error());
  const now: number = version.value()[0].getNumber("user_version");
  if (now == 1) return ok<boolean, string>(true);
  if (now > 1) return err<boolean, string>("es de un pro-agent más nuevo");
  const made = db.exec("BEGIN IMMEDIATE;" + schema + "COMMIT;");
  if (made.isOk()) return made;
  db.exec("ROLLBACK");
  // Puede haberla creado otro a la vez.
  const again = db.first("PRAGMA user_version");
  return again.isOk() && again.value()[0].getNumber("user_version") == 1 ? ok<boolean, string>(true) : made;
}

/** La base, abierta la primera vez que hace falta. */
export function store(): Result<Database, string> {
  if (opened.length > 0) return ok<Database, string>(opened[0]);
  // Se crea ya cerrada a los demás.
  if (existsSync(file()) == false) spawnSync("/bin/sh", ["-c", "umask 077; mkdir -p \"$(dirname \"$1\")\" && : >> \"$1\"", "sh", file()]);
  const made = open(file());
  if (made.isOk() == false) return err<Database, string>("historial: no se puede abrir " + file() + ": " + made.error());
  const ready = prepare(made.value());
  if (ready.isOk() == false) { made.value().close(); return err<Database, string>("historial: " + file() + ": " + ready.error()); }
  opened = [made.value()];
  secrets = environmentSecrets();
  return made;
}

function clean(text: string): string { return cover(text, secretsIn(text, [...secrets, ...storedValues()])); }

export interface Piece { role: string; name: string; text: string; }

/** Un registro de la sesión como se guarda, con las claves tapadas. Sin rol si no se guarda. */
export function pieceOf(role: string, content: string): Piece {
  const eol: number = content.indexOf("\n");
  const head: string = eol < 0 ? content : content.substring(0, eol);
  const rest: string = eol < 0 ? "" : content.substring(eol + 1);
  if (role == "user" || role == "assistant") return { role: content.length > 0 ? role : "", name: "", text: clean(content) };
  if (role == "tool") return { role: role, name: "", text: clean(rest) };
  if (role == "call") {
    const next: number = rest.indexOf("\n");
    return { role: role, name: next < 0 ? rest : rest.substring(0, next), text: next < 0 ? "" : clean(rest.substring(next + 1)) };
  }
  // De lo adjunto, solo cómo se llama.
  if (role == "image" || role == "file") return { role: role, name: clean(head), text: "" };
  return { role: "", name: "", text: "" };
}

export function titleOf(text: string): string {
  const body: string = text.startsWith(summaryStart) ? text.substring(summaryStart.length) : text;
  const rows: string[] = body.split("\n").map((row: string): string => row.trim()).filter((row: string): boolean => row.length > 0);
  if (rows.length == 0) return "";
  const letters: string[] = rows[0].split("");
  return (text.startsWith(summaryStart) ? "(sigue) " : "") + (letters.length <= 90 ? rows[0] : letters.slice(0, 89).join("") + "…");
}

/** La ruta de una carpeta de sesiones, que lleva "_" donde iban las "/": entre las posibles, la que existe. */
export function folderPath(folder: string): string {
  const found: string = existing("", folder.split("_"), 1);
  return found.length > 0 ? found : folder.replaceAll("_", "/");
}
function existing(base: string, parts: string[], from: number): string {
  if (from >= parts.length) return base;
  let name: string = "";
  for (let i = from; i < parts.length; i++) {
    name = i == from ? parts[i] : name + "_" + parts[i];
    if (name.length == 0 || existsSync(base + "/" + name) == false) continue;
    const found: string = existing(base + "/" + name, parts, i + 1);
    if (found.length > 0) return found;
  }
  return "";
}
export function folderOf(path: string): string { const parts: string[] = path.split("/"); return parts.length > 1 ? parts[parts.length - 2] : ""; }
/** Cuándo empezó: es el nombre del fichero. */
export function startOf(path: string): number { const parts: string[] = path.split("/"); const n: number = parseInt(parts[parts.length - 1].split(".")[0]); return n > 0 ? n : 0; }

/** Una sesión que se está leyendo o escribiendo. */
export class Session {
  id: number = 0;
  file: string = "";
  title: string = "";
  input: number = 0;
  output: number = 0;
  rawInput: number = -1;       // -1: aún no se sabe desde dónde cuenta
  rawOutput: number = -1;
}

/** Apunta un registro. `carried`: lo que llevaba el contador si la sesión sigue a otra; -1 si no se sabe. */
export function addRecord(db: Database, session: rc<Session>, role: string, content: string, at: number, carriedInput: number, carriedOutput: number): Result<boolean, string> {
  let s: rc<Session> = session;
  const size: number = record(role, content).length;
  if (role == "usage") {
    const numbers: number[] = content.split(" ").map((one: string): number => parseInt(one));
    if (numbers.length == 3) {
      if (s.rawInput < 0) {
        const follows: boolean = s.title.startsWith("(sigue) ");
        s.rawInput = follows ? (carriedInput < 0 ? numbers[1] : carriedInput) : 0;
        s.rawOutput = follows ? (carriedOutput < 0 ? numbers[2] : carriedOutput) : 0;
      }
      s.input = s.input + Math.max(0, numbers[1] - s.rawInput);
      s.output = s.output + Math.max(0, numbers[2] - s.rawOutput);
      s.rawInput = numbers[1];
      s.rawOutput = numbers[2];
    }
  }
  const piece: Piece = pieceOf(role, content);
  if (piece.role.length > 0) {
    if (role == "user" && s.title.length == 0) s.title = titleOf(piece.text);
    const values: Value[] = [s.id, at, piece.role, piece.name, piece.text];
    const added = db.run("INSERT INTO record (session, at, role, name, text) VALUES (?, ?, ?, ?, ?)", values);
    if (added.isOk() == false) return err<boolean, string>(added.error());
  }
  const values: Value[] = [s.title, at, size, s.input, s.output, Math.max(0, s.rawInput), Math.max(0, s.rawOutput), s.id];
  const changed = db.run("UPDATE session SET title = ?, updated = ?, bytes = bytes + ?, input = ?, output = ?, raw_input = ?, raw_output = ? WHERE id = ?", values);
  return changed.isOk() ? ok<boolean, string>(true) : err<boolean, string>(changed.error());
}

/** La sesión de ese fichero; si no está, la crea. */
export function sessionFor(db: Database, path: string, project: string): Result<rc<Session>, string> {
  let s: rc<Session> = new Session();
  s.file = path;
  const known = db.first("SELECT * FROM session WHERE file = ?", [path]);
  if (known.isOk() == false) return err<rc<Session>, string>(known.error());
  if (known.value().length > 0) {
    const row: Row = known.value()[0];
    s.id = row.getNumber("id");
    s.title = row.getText("title");
    s.input = row.getNumber("input");
    s.output = row.getNumber("output");
    if (row.getNumber("raw_input") > 0) { s.rawInput = row.getNumber("raw_input"); s.rawOutput = row.getNumber("raw_output"); }
    return ok<rc<Session>, string>(s);
  }
  const values: Value[] = [path, folderOf(path), project, startOf(path), startOf(path)];
  const made = db.run("INSERT INTO session (file, folder, path, started, updated) VALUES (?, ?, ?, ?, ?)", values);
  if (made.isOk() == false) return err<rc<Session>, string>(made.error());
  s.id = made.value().lastId;
  return ok<rc<Session>, string>(s);
}

/** Lo que se escribe para buscar, como lo pide FTS5: todas las palabras, y valen por su principio. */
export function matchOf(text: string): string {
  return text.replaceAll("\"", " ").split(" ").filter((word: string): boolean => word.split("").some((c: string): boolean => c.charCodeAt(0) >= 128 || (c >= "0" && c <= "9") || (c >= "A" && c <= "Z") || (c >= "a" && c <= "z")))
    .map((word: string): string => "\"" + word + "\"*").join(" ");
}
