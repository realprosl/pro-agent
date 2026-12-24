// La vuelta del navegador tras entrar en una cuenta (OAuth). Un plugin la pide desde una orden
// suya ("callback", ver plugin_commands.ts): se escucha un rato solo en este equipo, y lo que
// el navegador trae en la dirección se le pasa al plugin.
import { listen, Server, Socket } from "estatic:net";

const page: string = "<!doctype html><meta charset=utf-8><title>pro-agent</title><body style=\"font:18px system-ui;margin:20vh auto;max-width:28em;text-align:center\"><p>Vuelve a pro-agent. Ya puedes cerrar esta pestaña.";
const patience: number = 300000;

// La espera en marcha (otra nueva la sustituye) y lo que ha traído.
let turn: number = 0;
let until: number = 0;
let arrived: string = "";

let expected: string = "";      // "127.0.0.1:<puerto><ruta>?"

/** Deja de escuchar. */
export function stopCallback(): void { turn = turn + 1; expected = ""; }

// Atiende una conexión: lo que trae la dirección, o "" si no es la que se espera (el navegador
// también pide el icono, y abre conexiones que no usa).
async function answer(client: Socket, path: string): Promise<string> {
  const source: CancellationSource = createCancellation();
  let request: string = "";
  while (request.includes("\r\n\r\n") == false && request.length < 16000) {
    const part = await client.readUntil(8192, 2000, cancellationToken(source));
    if (part.isOk() == false || part.value().length == 0) break;
    request = request + part.value();
  }
  const words: string[] = request.split("\r\n")[0].split(" ");
  const target: string = words.length > 1 && words[0] == "GET" ? words[1] : "";
  const ours: boolean = target.startsWith(path + "?");
  const body: string = ours ? page : "";
  await client.write("HTTP/1.1 " + (ours ? "200 OK" : "404 Not Found") + "\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: " + numberToString(body.length) + "\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n" + body);
  client.end();
  return ours ? target.substring(path.length + 1) : "";
}

async function wait(server: Server, path: string, mine: number): Promise<void> {
  const source: CancellationSource = createCancellation();
  while (mine == turn && arrived.length == 0 && Date.now() < until) {
    const client = await server.acceptUntil(500, cancellationToken(source));
    if (client.isOk() == false) continue;
    const query: string = await answer(client.value(), path);
    if (mine == turn) arrived = query;
  }
  server.close();
}

/** Lo que ha traído el navegador, una sola vez; "" si aún no ha vuelto. */
export function takeCallback(): string {
  const query: string = arrived;
  if (query.length > 0) { stopCallback(); arrived = ""; }
  return query;
}

/** Si `text` es la dirección que se espera, pegada a mano porque el navegador está en otro equipo, la da por
 *  llegada. */
export function pastedCallback(text: string): boolean {
  if (expected.length == 0 || Date.now() >= until) return false;
  const address: string = text.trim();
  for (const start of ["http://127.0.0.1", "http://localhost", "127.0.0.1", "localhost"]) {
    if (address.startsWith(start + expected) == false || address.includes(" ") || address.includes("\n")) continue;
    arrived = address.substring(start.length + expected.length).split("#")[0];
    return true;
  }
  return false;
}

/** Espera GET <path>?… en 127.0.0.1:<port>, cinco minutos como mucho. Se recoge con takeCallback. */
export function awaitCallback(port: number, path: string): Result<boolean, string> {
  stopCallback();
  const server = listen(port, "127.0.0.1");
  if (server.isOk() == false) return err<boolean>(`el puerto ${port} está ocupado`);
  arrived = "";
  until = Date.now() + patience;
  expected = ":" + numberToString(port) + path + "?";
  spawn(wait(server.value(), path, turn));
  return ok(true);
}
