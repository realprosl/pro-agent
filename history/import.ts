// Mete en el historial las sesiones que no están o están a medias: las de antes de tener el plugin y las de cuando
// estuvo quitado. Va en otro proceso (worker:history-import), porque pueden ser muchas.
import { readFileSync, readdirSync, statSync } from "estatic:fs";
import { Database, Value } from "sqlite/sqlite";
import { Transcript, cleanUtf8, parseTranscript } from "../common";
import { Session, addRecord, sessionFor, sessionsFolder, store } from "./store";

function names(folder: string): string[] {
  const found = readdirSync(folder);
  return found.isOk() ? found.value() : [];
}

// Lo que ya había de esa sesión se cambia entero.
function readOne(db: Database, path: string, at: number): Result<boolean, string> {
  const data = readFileSync(path);
  if (data.isOk() == false) return err<boolean, string>("no se puede leer");
  const text: string = data.value();
  const parsed = parseTranscript(text);
  if (parsed.isOk() == false) return err<boolean, string>(parsed.error());
  const all: Transcript = parsed.value();
  const values: Value[] = [path];
  const old = db.run("DELETE FROM session WHERE file = ? AND path = ''", values);
  if (old.isOk() == false) return err<boolean, string>(old.error());
  // Si se sabe de qué carpeta es, se conserva.
  db.run("DELETE FROM record WHERE session = (SELECT id FROM session WHERE file = ?)", values);
  db.run("UPDATE session SET title = '', bytes = 0, input = 0, output = 0, raw_input = 0, raw_output = 0 WHERE file = ?", values);
  const made = sessionFor(db, path, "");
  if (made.isOk() == false) return err<boolean, string>(made.error());
  const session: rc<Session> = made.value();
  for (let i = 0; i < all.roles.length; i++) {
    const done = addRecord(db, session, all.roles[i], cleanUtf8(all.contents[i]), at, -1, -1);
    if (done.isOk() == false) return done;
  }
  // Los bytes no válidos cambian lo que mide: vale lo que mide el fichero.
  const size: Value[] = [text.length, session.id];
  const fixed = db.run("UPDATE session SET bytes = ? WHERE id = ?", size);
  return fixed.isOk() ? ok<boolean, string>(true) : err<boolean, string>(fixed.error());
}

/** Devuelve cuántas ha metido. Las que alguien está escribiendo ahora se dejan para otra vez. */
export function importSessions(now: number): Result<number, string> {
  const made = store();
  if (made.isOk() == false) return err<number, string>(made.error());
  const db: Database = made.value();
  const known: Map<string, number> = new Map<string, number>();
  const rows = db.all("SELECT file, bytes FROM session");
  if (rows.isOk() == false) return err<number, string>(rows.error());
  for (const row of rows.value()) known.set(row.getText("file"), row.getNumber("bytes"));
  let count: number = 0;
  for (const folder of names(sessionsFolder())) {
    for (const name of names(sessionsFolder() + "/" + folder)) {
      const path: string = sessionsFolder() + "/" + folder + "/" + name;
      const about = statSync(path);
      if (name.endsWith(".log") == false || about.isOk() == false || about.value().size == 0) continue;
      if ((known.get(path) ?? -1) == about.value().size || now - about.value().mtimeMs < 60000) continue;
      if (db.exec("BEGIN IMMEDIATE").isOk() == false) continue;
      const done = readOne(db, path, Math.floor(about.value().mtimeMs));
      if (done.isOk() && db.exec("COMMIT").isOk()) count = count + 1; else db.exec("ROLLBACK");
    }
  }
  return ok<number, string>(count);
}
