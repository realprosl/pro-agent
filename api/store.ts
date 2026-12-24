// Las tareas que llegan por la API: ~/.pro-agent/api.db, con las de todos los proyectos. Es otro fichero que el del
// historial a propósito: cada plugin lleva su SQLite, y dos copias en un mismo proceso no pueden abrir el mismo.
import process from "estatic:process";
import { spawnSync } from "estatic:child_process";
import { existsSync } from "estatic:fs";
import { Database, Row, Value, open } from "sqlite/sqlite";
import { list, object, quoted } from "./reply";

function file(): string { return (process.env["HOME"] ?? "") + "/.pro-agent/api.db"; }

// state: queued, running, permission, done, failed o cancelled. `pid`, el pro-agent que la lleva.
const schema: string = `
CREATE TABLE task (id INTEGER PRIMARY KEY AUTOINCREMENT, path TEXT NOT NULL, pid INTEGER NOT NULL, text TEXT NOT NULL, fresh INTEGER NOT NULL, deny INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'queued', answer TEXT NOT NULL DEFAULT '', error TEXT NOT NULL DEFAULT '', created INTEGER NOT NULL, started INTEGER, ended INTEGER);
CREATE INDEX task_path ON task (path, id);
CREATE TABLE step (id INTEGER PRIMARY KEY, task INTEGER NOT NULL REFERENCES task (id) ON DELETE CASCADE, at INTEGER NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, text TEXT NOT NULL);
CREATE INDEX step_task ON step (task, id);
PRAGMA user_version = 1;`;

const closed: Database[] = [];
let opened: Database[] = closed;

function versionOf(db: Database): number {
  const rows = db.first("PRAGMA user_version");
  return rows.isOk() ? rows.value()[0].getNumber("user_version") : -1;
}

export function tasksStore(): Result<Database, string> {
  if (opened.length > 0) return ok<Database, string>(opened[0]);
  if (existsSync(file()) == false) spawnSync("/bin/sh", ["-c", "umask 077; mkdir -p \"$(dirname \"$1\")\" && : >> \"$1\"", "sh", file()]);
  const made = open(file());
  if (made.isOk() == false) return err<Database, string>("api: no se puede abrir " + file() + ": " + made.error());
  const db: Database = made.value();
  const wal = db.exec("PRAGMA journal_mode = WAL");
  if (wal.isOk() == false) { db.close(); return err<Database, string>("api: " + file() + ": " + wal.error()); }
  if (versionOf(db) == 0) {
    const done = db.exec("BEGIN IMMEDIATE;" + schema + "COMMIT;");
    if (done.isOk() == false) db.exec("ROLLBACK");      // puede haberla creado otro a la vez
  }
  if (versionOf(db) != 1) { db.close(); return err<Database, string>("api: " + file() + " es de otra versión de pro-agent, o está mal"); }
  opened = [db];
  return ok<Database, string>(db);
}

const fields: string = "SELECT id, path, text, state, answer, error, strftime('%Y-%m-%dT%H:%M:%SZ', created / 1000, 'unixepoch') AS created, strftime('%Y-%m-%dT%H:%M:%SZ', started / 1000, 'unixepoch') AS started, strftime('%Y-%m-%dT%H:%M:%SZ', ended / 1000, 'unixepoch') AS ended FROM task";
function maybe(row: Row, name: string): string { return row.isNull(name) ? "null" : quoted(row.getText(name)); }

export function taskJson(row: Row, more: string[][]): string {
  return object([["id", row.getText("id")], ["project", quoted(row.getText("path"))], ["state", quoted(row.getText("state"))], ["text", quoted(row.getText("text"))], ["answer", quoted(row.getText("answer"))], ["error", quoted(row.getText("error"))],
    ["created", maybe(row, "created")], ["started", maybe(row, "started")], ["ended", maybe(row, "ended")], ...more]);
}

/** Una tarea; ninguna si no existe o es de otra carpeta (`path` "" es cualquiera). */
export function findTask(db: Database, id: string, path: string): Row[] {
  const values: Value[] = [id, path, path];
  const rows = db.first(fields + " WHERE id = CAST(? AS INTEGER) AND (? = '' OR path = ?)", values);
  return rows.isOk() ? rows.value() : [];
}

/** Las últimas, en JSON. */
export function listTasks(db: Database, path: string, state: string, limit: number): Result<string, string> {
  const values: Value[] = [path, path, state, state, limit];
  const rows = db.all(fields + " WHERE (? = '' OR path = ?) AND (? = '' OR state = ?) ORDER BY id DESC LIMIT ?", values);
  if (rows.isOk() == false) return err<string, string>(rows.error());
  return ok<string, string>(list(rows.value().map((row: Row): string => taskJson(row, []))));
}
