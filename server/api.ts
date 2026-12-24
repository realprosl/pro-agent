// La API de pro-agent-server: los proyectos, y lo de todos ellos (sesiones y tareas). Lo de cada agente, bajo
// /p/<nombre>/api/, lo contesta él.
import { ApiReply, ApiRequest } from "easy-ui/html";
import { Asked, limitOf, list, object, problem as wrong, quoted, reply } from "../api/reply";
import { answerOf, payloadOf } from "../api/bridge";
import { listTasks, tasksStore } from "../api/store";
import { sessionsApi } from "../history/api";
import { store } from "../history/store";
import { field } from "../views";
import { add, busy, problem } from "./add";
import { Status, startProject, statusOf, stopProject } from "./children";
import { Project, forgetProject, projects } from "./projects";

function named(name: string): Project[] { return projects.peek().filter((p: Project): boolean => p.name == name); }
function projectJson(p: Project): string {
  const now: Status = statusOf(p.name);
  return object([["name", quoted(p.name)], ["path", quoted(p.path)], ["state", quoted(now.state.length == 0 ? "stopped" : now.state)], ["error", quoted(now.problem)]]);
}
function everything(status: number): string { return reply(status, object([["projects", list(projects.peek().map((p: Project): string => projectJson(p)))], ["busy", quoted(busy.peek())], ["error", quoted(problem.peek())]])); }

function projectsApi(asked: Asked): string {
  const method: string = asked.text("method");
  const rest: string[] = asked.rest();
  if (rest.length == 0) {
    if (method == "GET") return everything(200);
    if (method != "POST") return wrong(405, "se usa con GET o POST");
    if (busy.peek().length > 0) return wrong(409, "ahora se está " + busy.peek());
    return add(field(asked.text("body"), "source")) ? everything(busy.peek().length > 0 ? 202 : 201) : wrong(400, problem.peek());
  }
  const found: Project[] = named(rest[0]);
  if (found.length == 0) return wrong(404, "no hay ningún proyecto " + rest[0]);
  const name: string = found[0].name;
  if (rest.length == 1 && method == "GET") return reply(200, projectJson(found[0]));
  if (rest.length == 1 && method == "DELETE") {
    stopProject(name);
    forgetProject(name);
    return everything(200);
  }
  if (rest.length != 2 || method != "POST" || (rest[1] != "start" && rest[1] != "stop")) return wrong(404, "no existe");
  if (rest[1] == "start") startProject(found[0]); else stopProject(name);
  return reply(202, projectJson(found[0]));
}

// project=<nombre> deja solo lo de ese.
function answer(asked: Asked): string {
  const what: string = asked.text("path").split("/")[2];
  if (what == "projects") return projectsApi(asked);
  if (what != "sessions" && what != "tasks") return wrong(404, "aquí hay projects, sessions y tasks; lo de un proyecto, en /p/<nombre>/api/");
  const wanted: string = asked.param("project");
  const found: Project[] = named(wanted);
  if (wanted.length > 0 && found.length == 0) return wrong(404, "no hay ningún proyecto " + wanted);
  const path: string = wanted.length == 0 ? "" : found[0].path;
  if (what == "sessions") {
    const made = store();
    return made.isOk() ? sessionsApi(made.value(), asked, path.replaceAll("/", "_")) : wrong(503, made.error());
  }
  if (asked.text("method") != "GET" || asked.rest().length > 0) return wrong(404, "aquí solo se ven; para mandar una, POST /p/<nombre>/api/tasks");
  const made = tasksStore();
  if (made.isOk() == false) return wrong(503, made.error());
  const all = listTasks(made.value(), path, asked.param("state"), limitOf(asked.param("limit"), 50, 500));
  return all.isOk() ? reply(200, all.value()) : wrong(503, all.error());
}

export function serverApi(request: ApiRequest): ApiReply { return answerOf(answer(new Asked(payloadOf(request)))).reply; }
