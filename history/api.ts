// GET /api/sessions: el historial para otros programas. Lo usan el plugin history y pro-agent-server.
import { Database, Row, Value } from "sqlite/sqlite";
import { Asked, isNumber, limitOf, list, object, problem, quoted, reply } from "../api/reply";
import { folderPath, matchOf } from "./store";

const fields: string = "session.id AS id, title, folder, path, input, output, strftime('%Y-%m-%dT%H:%M:%SZ', started / 1000, 'unixepoch') AS started, strftime('%Y-%m-%dT%H:%M:%SZ', updated / 1000, 'unixepoch') AS updated";

function sessionJson(row: Row, more: string[][]): string {
  const known: string = row.getText("path");
  return object([["id", row.getText("id")], ["project", quoted(known.length > 0 ? known : folderPath(row.getText("folder")))], ["title", quoted(row.getText("title"))], ["started", quoted(row.getText("started"))], ["updated", quoted(row.getText("updated"))],
    ["input_tokens", row.getText("input")], ["output_tokens", row.getText("output")], ...more]);
}

/** `folder` es la carpeta de sesiones de un proyecto; "", todos. */
export function sessionsApi(db: Database, asked: Asked, folder: string): string {
  if (asked.text("method") != "GET") return problem(405, "se usa con GET");
  const rest: string[] = asked.rest();
  if (rest.length == 0) return found(db, asked, folder);
  if (rest.length != 1 || isNumber(rest[0]) == false) return problem(404, "no existe");
  const rows = db.first("SELECT " + fields + " FROM session WHERE id = CAST(? AS INTEGER)", [rest[0]]);
  if (rows.isOk() == false) return problem(503, rows.error());
  if (rows.value().length == 0) return problem(404, "no hay ninguna sesión " + rest[0]);
  const records = db.all("SELECT role, name, text, strftime('%Y-%m-%dT%H:%M:%SZ', at / 1000, 'unixepoch') AS at FROM record WHERE session = CAST(? AS INTEGER) ORDER BY id", [rest[0]]);
  if (records.isOk() == false) return problem(503, records.error());
  return reply(200, sessionJson(rows.value()[0], [["records", list(records.value().map((r: Row): string => object([["at", quoted(r.getText("at"))], ["role", quoted(r.getText("role"))], ["name", quoted(r.getText("name"))], ["text", quoted(r.getText("text"))]])))]]));
}

function found(db: Database, asked: Asked, folder: string): string {
  const wanted: string = asked.param("q");
  const limit: number = limitOf(asked.param("limit"), 50, 500);
  if (wanted.length == 0) {
    const values: Value[] = [folder, folder, limit];
    const rows = db.all("SELECT " + fields + " FROM session WHERE title != '' AND (? = '' OR folder = ?) ORDER BY session.updated DESC LIMIT ?", values);
    return rows.isOk() ? reply(200, list(rows.value().map((row: Row): string => sessionJson(row, [])))) : problem(503, rows.error());
  }
  const match: string = matchOf(wanted);
  if (match.length == 0) return problem(400, "q no lleva ninguna palabra");
  const values: Value[] = [match, folder, folder];
  const rows = db.all("SELECT " + fields + ", snippet(search, 0, '«', '»', '…', 12) AS bit FROM search JOIN record ON record.id = search.rowid JOIN session ON session.id = record.session WHERE search MATCH ? AND (? = '' OR folder = ?) ORDER BY rank LIMIT 1000", values);
  if (rows.isOk() == false) return problem(503, rows.error());
  // La primera de cada sesión, que es donde mejor sale.
  const seen: string[] = [];
  const out: string[] = [];
  for (const row of rows.value()) {
    if (seen.includes(row.getText("id")) || out.length >= limit) continue;
    seen.push(row.getText("id"));
    out.push(sessionJson(row, [["match", quoted(row.getText("bit"))]]));
  }
  return reply(200, list(out));
}
