// Abre pro-agent en el navegador: "pro-agent --web", o "/web" desde el terminal, que sigue abierto
// y enseña lo mismo. La página maneja el agente, con todo lo que él puede hacer: easy-ui escucha
// solo en este equipo y pide la clave que va en la dirección.
//
// "pro-agent --serve" es para usarlo desde otros equipos: la clave es siempre la misma y se escribe
// al entrar, y además del navegador admite terminales (--connect).
import { serve } from "easy-ui/html";
import { Remota } from "../tui/app";
import { projectPath } from "../tui/ui";
import { answerApi } from "./api";
import { Pagina } from "./app";
import { estilo } from "./estilo";

const firstPort: number = 4747;
let address: string = "";

/** La dirección. Con `port` 0, el primer puerto libre desde 4747. */
export function startWeb(port: number): Result<string, string> {
  if (address.length > 0) return ok(address);
  const tries: number = port > 0 ? 1 : 20;
  let problem: string = "";
  for (let i = 0; i < tries; i++) {
    const url = serve(Pagina, { port: (port > 0 ? port : firstPort) + i, title: `pro-agent · ${projectPath()}`, css: estilo, api: answerApi });
    if (url.isOk()) { address = url.value(); return ok(address); }
    problem = url.error();
  }
  return err<string>(problem);
}

/** Uno de los de pro-agent-server: detrás de él, en el primer puerto libre. Devuelve cuál. */
export function startBehind(key: string): Result<number, string> {
  let problem: string = "";
  for (let port = firstPort + 100; port < firstPort + 400; port++) {
    const url = serve(Pagina, { port: port, token: key, login: true, terminal: Remota, title: `pro-agent · ${projectPath()}`, css: estilo, api: answerApi });
    if (url.isOk()) return ok(port);
    problem = url.error();
  }
  return err<number>(problem);
}

/** El servidor. `domain` es el nombre con el que se llega desde fuera, si hay delante un proxy. */
export function startServer(host: string, port: number, domain: string, key: string): Result<string, string> {
  const at: number = port > 0 ? port : firstPort;
  const url = serve(Pagina, { port: at, host: host, hosts: domain.length > 0 ? [domain] : [], token: key, login: true, terminal: Remota, title: "pro-agent", css: estilo, api: answerApi });
  if (url.isOk() == false) return url;
  return ok(domain.length > 0 ? "https://" + domain + "/" : url.value());
}
