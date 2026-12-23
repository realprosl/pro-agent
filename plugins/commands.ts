// Las órdenes de siempre: /help, /new, /model… Aquí está qué se ofrece y qué cuenta; hacerlo es cosa del
// núcleo, al que se le pide con registros ("do", ver tui/plugin_commands.ts).
import { record } from "../common";
import { Payload } from "../piece";

const own: string[][] = [
  ["help", "órdenes y teclas"],
  ["new", "empieza otra conversación"],
  ["compact", "resume lo hablado para dejar sitio"],
  ["model", "elige el modelo"],
  ["tools", "las herramientas que tiene el agente"],
  ["plugin", "instala, actualiza y quita plugins"],
  ["web", "ábrelo en el navegador"],
  ["clear", "limpia la pantalla"],
  ["quit", "sale"],
];

const usage: string[][] = [["compact", " [qué conservar]"], ["model", " [nombre]"]];

const keys: string = "enter envía · alt+enter o \\ al final: otra línea · esc cancela\n/ enseña las órdenes, y tab completa la marcada\npgup/pgdn o mayús+↑/↓ desplazan · ↑/↓ historial · ctrl+o salida completa · ctrl+b barra de agentes · ctrl+c sale\nctrl+v pega del portapapeles (imagen o texto) · @ruta adjunta un archivo · ctrl+x quita el último adjunto\nctrl+r dicta";

@dlexport("plugin_info") function info(): string {
  return "commands\n" + own.map((row: string[]): string => "command:" + row[0]).join(",") + "\ncommands: las órdenes de siempre (/help, /new, /model…)\n"
    + own.map((row: string[]): string => "command:" + row[0] + ": " + row[1]).join("\n");
}

function help(data: constRef<Payload>): string {
  return data.all("command").map((name: string): string => {
    const more: string[][] = usage.filter((row: string[]): boolean => row[0] == name);
    return "/" + name + (more.length > 0 ? more[0][1] : "");
  }).join("  ") + "\n" + keys;
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service.startsWith("command:") == false) return err<string>("servicio desconocido: " + service);
  const name: string = service.substring(8);
  const data: Payload = new Payload(payload);
  if (name == "help") return ok("do\n" + record("notice", help(data)));
  if (name == "tools") return ok("do\n" + record("notice", "herramientas: " + data.all("tool").join(", ")));
  return ok("do\n" + record(name, data.text("args")));
}
