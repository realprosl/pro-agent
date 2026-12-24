// De dónde se instala algo (skills y plugins): un repositorio Git o una carpeta.
import process from "estatic:process";
import { dirname } from "estatic:path";
import { shellQuote } from "./common";

export class Request {
  url: string; branch: string; path: string; local: boolean; wanted: string; toProject: boolean;
  constructor() { this.url = ""; this.branch = ""; this.path = ""; this.local = false; this.wanted = ""; this.toProject = false; }
}

export function words(text: string): string[] {
  return text.split(" ").filter((word: string): boolean => word.length > 0);
}

// <origen> [nombre | *] [--project]. El origen: usuario/repo[/carpeta], una URL de
// Git, la dirección de una carpeta en GitHub o una ruta local.
export function parseRequest(text: string, usage: string): Result<Request, string> {
  const request: Request = new Request();
  const parts: string[] = [];
  for (const word of words(text)) {
    if (word == "--project") request.toProject = true;
    else if (word.startsWith("-")) return err<Request>("opción desconocida: " + word);
    else parts.push(word);
  }
  if (parts.length == 0 || parts.length > 2) return err<Request>(usage);
  if (parts.length == 2) request.wanted = parts[1];
  const source: string = parts[0];
  if (source.startsWith("/") || source.startsWith("./") || source.startsWith("../") || source.startsWith("~/")) {
    request.local = true;
    request.path = source.startsWith("~/") ? (process.env["HOME"] ?? "") + source.substring(1) : source;
    return ok(request);
  }
  const github: string = "https://github.com/";
  if (source.startsWith(github) && (source.includes("/tree/") || source.includes("/blob/"))) {
    const steps: string[] = source.substring(github.length).split("/");
    if (steps.length < 4) return err<Request>("dirección de GitHub no reconocida: " + source);
    request.url = github + steps[0] + "/" + steps[1];
    request.branch = steps[3];
    request.path = steps.slice(4).join("/");
    if (request.path.endsWith("SKILL.md")) request.path = dirname("/" + request.path).substring(1);
    return ok(request);
  }
  if (source.startsWith("https://") || source.startsWith("ssh://") || source.startsWith("git@") || source.startsWith("file:///")) { request.url = source; return ok(request); }
  const steps: string[] = source.split("/");
  if (source.includes(":") || steps.length < 2 || steps[0].length == 0 || steps[1].length == 0) return err<Request>("origen no reconocido: " + source);
  request.url = github + steps[0] + "/" + steps[1];
  request.path = steps.slice(2).join("/");
  return ok(request);
}

// Sin preguntar usuario ni clave: no hay dónde contestar.
export function cloneCommand(request: Request, into: string): string {
  const branch: string = request.branch.length > 0 ? "--branch " + shellQuote(request.branch) + " " : "";
  return "mkdir -p " + shellQuote(dirname(into)) + " && GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND=\"${GIT_SSH_COMMAND:-ssh -oBatchMode=yes}\" git clone --quiet --depth 1 " + branch + "-- " + shellQuote(request.url) + " " + shellQuote(into);
}
