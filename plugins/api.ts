// Mandar tareas desde otros programas y ver cómo van (README, «API»). Servicios:
//
//   api:status, api:tasks, api:permission   lo que se pide bajo /api/ (web/api.ts)
//   state:api                               cómo va el agente: empieza y acaba las tareas
//   hook:session.record                     apunta los pasos de la que está en marcha
//   boot:api                                recoge las que dejó a medias un pro-agent que ya no está
//
// Una tarea es un mensaje, como si lo escribiera la persona. Van de una en una: la siguiente empieza cuando el
// agente queda libre.
import process from "estatic:process";
import { existsSync, readFileSync } from "estatic:fs";
import { spawnSync } from "estatic:child_process";
import { Database, Row, Value } from "sqlite/sqlite";
import { option, record } from "../common";
import { field } from "../views";
import { realPath } from "../paths";
import { cover, environmentSecrets, secretsIn } from "../guard/secrets";
import { storedValues } from "../keys";
import { Asked, isNumber, limitOf, object, problem, quoted, reply } from "../api/reply";
import { findTask, listTasks, taskJson, tasksStore } from "../api/store";

const maxText: number = 200000;
let root: string = ".";
let served: boolean = false;       // está para usarlo desde fuera
let secrets: string[] = [];
let current: number = 0;          // la que está en marcha; 0 si ninguna
let seenWorking: boolean = false; // el agente ya se ha puesto con ella
let phase: string = "idle";
let cancelling: boolean = false;

@dlexport("plugin_info") function info(): string { return "api\napi:status,api:tasks,api:permission,state:api,hook:session.record,boot:api\napi:tasks: tareas desde otros programas, con --web, --serve o pro-agent-server"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  root = realPath(option(options, "tool_root", "."));
  served = option(options, "served", "") == "1";
  secrets = environmentSecrets();
  return ok("");
}

function clean(text: string): string { return cover(text, secretsIn(text, [...secrets, ...storedValues()])); }

// --- Las tareas ---

function setState(db: Database, id: number, state: string): void { db.run("UPDATE task SET state = ? WHERE id = ?", [state, id]); }

function finish(db: Database, state: string, answer: string, error: string): void {
  // El texto hacía falta entero para mandarlo; ya no.
  const text = db.first("SELECT text FROM task WHERE id = ?", [current]);
  const values: Value[] = [state, clean(answer), clean(error), Date.now(), text.isOk() && text.value().length > 0 ? clean(text.value()[0].getText("text")) : "", current];
  db.run("UPDATE task SET state = ?, answer = ?, error = ?, ended = ?, text = ? WHERE id = ?", values);
  current = 0;
  cancelling = false;
}

// La siguiente, si el agente está libre: los registros que la empiezan.
function startNext(db: Database): string {
  if (current > 0 || phase != "idle") return "";
  const values: Value[] = [root, process.pid];
  const rows = db.first("SELECT id, text, fresh FROM task WHERE path = ? AND pid = ? AND state = 'queued' ORDER BY id LIMIT 1", values);
  if (rows.isOk() == false || rows.value().length == 0) return "";
  const row: Row = rows.value()[0];
  current = row.getNumber("id");
  seenWorking = false;
  db.run("UPDATE task SET state = 'running', started = ? WHERE id = ?", [Date.now(), current]);
  return (row.getNumber("fresh") == 1 ? record("new", "") : "") + record("send", row.getText("text"));
}

// Lo que cuenta el núcleo: registros phase y, al quedar libre, answer, failure y cancelled.
function changed(asked: Asked): string {
  const made = tasksStore();
  if (made.isOk() == false) return "";
  const db: Database = made.value();
  phase = asked.text("phase");
  if (current == 0) return startNext(db);
  if (phase != "idle") {
    seenWorking = true;
    if (phase == "confirm") {
      const rows = db.first("SELECT deny FROM task WHERE id = ?", [current]);
      if (rows.isOk() && rows.value().length > 0 && rows.value()[0].getNumber("deny") == 1) return record("answer", asked.text("question") + "\nn");
    }
    setState(db, current, phase == "confirm" ? "permission" : "running");
    return "";
  }
  // Libre, pero de antes de empezarla.
  if (seenWorking == false && asked.has("finished") == false) return "";
  const failure: string = asked.text("failure");
  if (cancelling || asked.has("cancelled")) finish(db, "cancelled", asked.text("answer"), "");
  else finish(db, failure.length > 0 ? "failed" : "done", asked.text("answer"), failure);
  return startNext(db);
}

// Que haya un proceso con ese número no basta: puede ser otro programa, o uno que ha muerto y nadie ha recogido
// (sin línea de órdenes).
function alive(pid: number): boolean {
  if (existsSync("/proc/self") == false) return spawnSync("kill", ["-0", numberToString(pid)]).status == 0;
  const line = readFileSync("/proc/" + numberToString(pid) + "/cmdline");
  return line.isOk() && line.value().includes("pro-agent");
}

// Las que llevaba otro que ya no está: la que tenía en marcha se ha perdido; las que esperaban, las lleva este.
function recover(): string {
  // Abrir pro-agent en un terminal no tiene que ponerse a hacer tareas de otro.
  if (served == false) return "";
  const made = tasksStore();
  if (made.isOk() == false) return record("error", made.error());
  const db: Database = made.value();
  const rows = db.all("SELECT DISTINCT pid FROM task WHERE path = ? AND state IN ('queued', 'running', 'permission')", [root]);
  if (rows.isOk() == false) return record("error", "api: " + rows.error());
  for (const row of rows.value()) {
    const pid: number = row.getNumber("pid");
    // Un número que se repite no es el de antes: este acaba de empezar y no lleva ninguna.
    if (pid != process.pid && alive(pid)) continue;
    const lost: Value[] = [Date.now(), root, pid];
    db.run("UPDATE task SET state = 'failed', error = 'pro-agent se cerró mientras la hacía', ended = ? WHERE path = ? AND pid = ? AND state IN ('running', 'permission')", lost);
    const waiting: Value[] = [process.pid, root, pid];
    db.run("UPDATE task SET pid = ? WHERE path = ? AND pid = ? AND state = 'queued'", waiting);
  }
  return startNext(db);
}

function step(role: string, content: string): void {
  if (current == 0 || ["assistant", "call", "tool"].includes(role) == false) return;
  const made = tasksStore();
  if (made.isOk() == false) return;
  const eol: number = content.indexOf("\n");
  const rest: string = eol < 0 ? "" : content.substring(eol + 1);
  const next: number = rest.indexOf("\n");
  const name: string = role == "call" ? (next < 0 ? rest : rest.substring(0, next)) : "";
  const text: string = role == "assistant" ? content : role == "tool" ? rest : next < 0 ? "" : rest.substring(next + 1);
  if (role == "assistant" && text.length == 0) return;
  const values: Value[] = [current, Date.now(), role == "assistant" ? "text" : role == "call" ? "tool" : "result", name, clean(text)];
  made.value().run("INSERT INTO step (task, at, kind, name, text) VALUES (?, ?, ?, ?, ?)", values);
}

// --- Las peticiones ---

function permissionOf(asked: Asked): string {
  if (asked.text("phase") != "confirm") return "null";
  const rules: string = asked.text("rules");
  return object([["id", asked.text("question")], ["tool", quoted(asked.text("tool"))], ["args", quoted(clean(asked.text("args")))], ["reason", quoted(asked.text("reason"))], ["rules", "[" + rules.split("\n").filter((one: string): boolean => one.length > 0).map(quoted).join(",") + "]"]]);
}

function taskWith(asked: Asked, row: Row): string { return taskJson(row, [["permission", row.getNumber("id") == current ? permissionOf(asked) : "null"]]); }
function isOver(state: string): boolean { return state == "done" || state == "failed" || state == "cancelled"; }

// Con wait=<segundos> no se contesta hasta que acabe, necesite un permiso o pase ese tiempo. `next`: "<id>\n<hasta cuándo>\n<código>".
function waitFor(asked: Asked, db: Database, id: string, until: number, status: number): string {
  const rows: Row[] = findTask(db, id, root);
  if (rows.length == 0) return problem(404, "no hay ninguna tarea " + id);
  const state: string = rows[0].getText("state");
  if (isOver(state) || state == "permission" || Date.now() >= until) return reply(isOver(state) ? 200 : status, taskWith(asked, rows[0]));
  return record("next", id + "\n" + numberToString(until) + "\n" + numberToString(status));
}
function untilOf(asked: Asked): number { return Date.now() + 1000 * (asked.param("wait").length == 0 || asked.param("wait") == "0" ? 0 : limitOf(asked.param("wait"), 0, 3600)); }

function create(asked: Asked, db: Database): string {
  const body: string = asked.text("body");
  const json: boolean = body.trim().startsWith("{");
  const text: string = json ? field(body, "text") : body;
  if (text.trim().length == 0) return problem(400, "falta el texto: {\"text\": \"…\"}, o el texto tal cual");
  if (text.length > maxText) return problem(400, "el texto es demasiado largo");
  const permissions: string = json ? field(body, "permissions") : "";
  if (permissions.length > 0 && permissions != "ask" && permissions != "deny") return problem(400, "permissions es ask o deny");
  const values: Value[] = [root, process.pid, text, json && field(body, "new") == "true" ? 1 : 0, permissions == "deny" ? 1 : 0, Date.now()];
  const made = db.run("INSERT INTO task (path, pid, text, fresh, deny, created) VALUES (?, ?, ?, ?, ?, ?)", values);
  if (made.isOk() == false) return problem(503, made.error());
  const id: number = made.value().lastId;
  phase = asked.text("phase");
  const start: string = startNext(db);
  return start + waitFor(asked, db, numberToString(id), untilOf(asked), 202);
}

function cancel(asked: Asked, db: Database, id: string): string {
  const rows: Row[] = findTask(db, id, root);
  if (rows.length == 0) return problem(404, "no hay ninguna tarea " + id);
  const state: string = rows[0].getText("state");
  if (isOver(state)) return problem(409, "ya había acabado");
  if (rows[0].getNumber("id") == current) {
    cancelling = true;
    return record("cancel", "") + record("next", id + "\n" + numberToString(Date.now() + 5000) + "\n202");
  }
  const values: Value[] = [Date.now(), id];
  db.run("UPDATE task SET state = 'cancelled', ended = ? WHERE id = CAST(? AS INTEGER) AND state = 'queued'", values);
  return waitFor(asked, db, id, 0, 200);
}

// Un paso por línea, según ocurren, y al final la tarea. `next`: "<último paso>".
function events(asked: Asked, db: Database, id: string): string {
  const task: Row[] = findTask(db, id, root);
  if (task.length == 0) return problem(404, "no hay ninguna tarea " + id);
  const last: string = asked.text("next");
  const at: string = last.length == 0 ? "0" : last.split(" ")[0];
  const before: string = last.length == 0 ? "" : last.split(" ")[1];
  const values: Value[] = [id, at];
  const rows = db.all("SELECT id, kind, name, text FROM step WHERE task = CAST(? AS INTEGER) AND id > CAST(? AS INTEGER) ORDER BY id LIMIT 200", values);
  if (rows.isOk() == false) return problem(503, rows.error());
  const steps: Row[] = rows.value();
  const state: string = task[0].getText("state");
  let out: string = steps.map((row: Row): string => object([["type", row.getText("kind") == "tool" ? "\"tool\"" : quoted(row.getText("kind"))], ...(row.getText("kind") == "tool" ? [["name", quoted(row.getText("name"))], ["args", quoted(row.getText("text"))]] : [["text", quoted(row.getText("text"))]])]) + "\n").join("");
  const over: boolean = isOver(state) && steps.length < 200;
  if (over) out = out + object([["type", "\"end\""], ["task", taskWith(asked, task[0])]]) + "\n";
  else if (state == "permission" && before != "permission") out = out + object([["type", "\"permission\""], ["permission", permissionOf(asked)]]) + "\n";
  const reached: string = steps.length > 0 ? steps[steps.length - 1].getText("id") : at;
  return record("status", "200") + record("media", "application/x-ndjson") + record("body", out) + (over ? "" : record("next", reached + " " + state));
}

function tasks(asked: Asked): string {
  const made = tasksStore();
  if (made.isOk() == false) return problem(503, made.error());
  const db: Database = made.value();
  const method: string = asked.text("method");
  const rest: string[] = asked.rest();
  if (rest.length == 2 && rest[1] == "events" && method == "GET" && isNumber(rest[0])) return events(asked, db, rest[0]);
  const next: string = asked.text("next");
  if (next.length > 0) { const parts: string[] = next.split("\n"); return waitFor(asked, db, parts[0], limitOf(parts[1], 0, 9007199254740991), limitOf(parts[2], 202, 599)); }
  if (rest.length == 0 && method == "POST") return create(asked, db);
  if (rest.length == 0 && method == "GET") {
    const all = listTasks(db, root, asked.param("state"), limitOf(asked.param("limit"), 50, 500));
    return all.isOk() ? reply(200, all.value()) : problem(503, all.error());
  }
  if (rest.length != 1 || isNumber(rest[0]) == false) return problem(404, "no existe");
  if (method == "GET") return waitFor(asked, db, rest[0], untilOf(asked), 200);
  return method == "DELETE" ? cancel(asked, db, rest[0]) : problem(405, "se usa con GET o DELETE");
}

function permission(asked: Asked): string {
  if (asked.text("method") == "GET") return reply(200, object([["permission", permissionOf(asked)]]));
  if (asked.text("method") != "POST") return problem(405, "se usa con GET o POST");
  const id: string = field(asked.text("body"), "id");
  const answer: string = field(asked.text("body"), "answer");
  const at: number = ["yes", "no", "session", "project"].indexOf(answer);
  if (isNumber(id) == false || at < 0) return problem(400, "hacen falta id (el del permiso) y answer: yes, no, session o project");
  if (asked.text("phase") != "confirm" || asked.text("question") != id) return problem(409, "ya no se pregunta eso");
  if (at > 1 && asked.text("rules").length == 0) return problem(409, "esto se pregunta siempre: yes o no");
  return record("answer", id + "\n" + ["y", "n", "a", "p"][at]) + reply(202, object([["ok", "true"]]));
}

function status(asked: Asked): string {
  if (asked.text("method") != "GET") return problem(405, "se usa con GET");
  return reply(200, object([["project", quoted(root)], ["state", quoted(asked.text("phase"))], ["task", current > 0 ? numberToString(current) : "null"], ["model", quoted(asked.text("model"))], ["permission", permissionOf(asked)]]));
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "boot:api") return ok(recover());
  const asked: Asked = new Asked(payload);
  if (service == "state:api") return ok(changed(asked));
  if (service == "hook:session.record") { step(asked.text("role"), asked.text("content")); return ok("pass"); }
  if (service == "api:tasks") return ok(tasks(asked));
  if (service == "api:permission") return ok(permission(asked));
  if (service == "api:status") return ok(status(asked));
  return err<string>("servicio desconocido: " + service);
}
