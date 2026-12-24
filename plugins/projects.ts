// Volver a la lista de proyectos, si pro-agent lo ha lanzado pro-agent-server. Servicios:
//
//   command:projects   /projects
//   key:alt+p          lo mismo
//   start:projects     lo dice al empezar
import process from "estatic:process";
import { record } from "../common";

function served(): boolean { return (process.env["PRO_AGENT_HUB"] ?? "").length > 0 && (process.env["PRO_AGENT_CHILD"] ?? "").length == 0; }

@dlexport("plugin_info") function info(): string {
  return "projects\nstart:projects" + (served() ? ",command:projects,key:alt+p\ncommand:projects: vuelve a la lista de proyectos" : "\nstart:projects: volver a la lista, en pro-agent-server");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "start:projects") return ok(served() ? "proyectos: /projects o alt+p" : "");
  if (service == "key:alt+p") return ok(record("command", "/projects"));
  if (service == "command:projects") return ok("do\n" + record("go", "/"));
  return err<string>("servicio desconocido: " + service);
}
