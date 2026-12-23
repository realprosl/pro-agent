// Lo primero que se ve: qué se puede hacer desde aquí y, en el navegador, la cabecera.
import { theme, Spread, Text } from "easy-ui/tui";
import { Payload, draw } from "../piece";
import { line } from "../views";
import { clase } from "../vistas/estilos";

@dlexport("plugin_info") function info(): string { return "welcome\nview:start,view:header\nview:start: qué se puede hacer, al empezar"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> { return err<string>("servicio desconocido: " + service); }

// Registros de views.ts: es un mensaje más de la conversación.
function start(data: constRef<Payload>): string {
  const lines: string[] = [
    `herramientas: ${data.all("tool").join(", ")}`,
    ...data.all("start"),
    `órdenes: ${data.all("command").map((name: string): string => "/" + name).join(" ")}`,
    "enter envía · esc cancela · ctrl+v pega una imagen · @ruta adjunta un archivo · ctrl+c sale",
    "re pág y av pág, o mayús+↑ y mayús+↓, suben y bajan por la conversación · ctrl+o enseña enteras las salidas largas"];
  return line("title", "pro-agent") + lines.map((text: string): string => line("dim", text)).join("");
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  const data: Payload = new Payload(payload);
  if (service == "view:start") return ok(start(data));
  const folder: string = data.text("folder");
  if (service != "view:header" || surface != "html") return ok("");
  return ok(draw(surface, () => Spread({ style: clase("cabecera") },
    Text("pro-agent", { color: theme().primary, bold: true }),
    Text(folder, { color: theme().muted }))));
}
