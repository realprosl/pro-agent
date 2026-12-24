// La pantalla de un pro-agent que corre en otro equipo (--serve), en este terminal. Aquí no hay agente
// ni plugins: solo se enseña y se teclea. Es un programa aparte, build/pro-agent-connect, que se puede
// copiar solo a otro equipo; "pro-agent --connect" lo lanza.
//
//   pro-agent-connect https://mi.servidor
import { argument, argumentCount, exitProcess } from "estatic:process";
import terminal from "estatic:terminal";
import { attach } from "easy-ui/remote";
import { askKey, remoteAddress, saveKey, savedKey } from "../web/access";

let address: string = "";
let key: string = "";

// La clave que ha valido se guarda para la próxima.
function opened(): void {
  if (savedKey(address) != key) saveKey(address, key);
}

async function run(): Promise<void> {
  const problem: string = await attach(address, key, opened);
  printError("pro-agent: " + address + ": " + problem);
  if (problem.includes("clave") && savedKey(address) == key) {
    saveKey(address, "");
    printError("Se ha olvidado la clave guardada: vuelve a conectar para escribir otra.");
  }
  exitProcess(1);
}

function connectTo(text: string): void {
  const wanted = remoteAddress(text);
  if (wanted.isOk() == false) { printError("pro-agent: " + wanted.error()); exitProcess(2); return; }
  address = wanted.value();
  key = savedKey(address);
  if (key.length == 0) key = askKey(address);
  if (key.length == 0) { printError("pro-agent: falta la clave (en el servidor: pro-agent --server-key)"); exitProcess(2); return; }
  run();
}

if (argumentCount() != 2 || argument(1).startsWith("-")) { print("uso: pro-agent-connect https://mi.servidor"); exitProcess(2); }
if (terminal.isTTY() == false) { printError("pro-agent: --connect necesita un terminal"); exitProcess(2); }
connectTo(argument(1));
