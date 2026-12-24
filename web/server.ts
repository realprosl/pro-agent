// Abre pro-agent en el navegador: "pro-agent --web", o "/web" desde el terminal, que sigue abierto
// y enseña lo mismo. La página maneja el agente, con todo lo que él puede hacer: easy-ui escucha
// solo en este equipo y pide la clave que va en la dirección.
import { serve } from "easy-ui/html";
import { projectPath } from "../tui/ui";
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
    const url = serve(Pagina, { port: (port > 0 ? port : firstPort) + i, title: `pro-agent · ${projectPath()}`, css: estilo });
    if (url.isOk()) { address = url.value(); return ok(address); }
    problem = url.error();
  }
  return err<string>(problem);
}
