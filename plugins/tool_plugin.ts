// Herramienta "plugin": el modelo propone un plugin para pro-agent (una orden, una
// herramienta, un panel…). Aquí solo se valida lo que pide; el núcleo (tui/proposal.ts) lo
// comprueba, SIEMPRE pregunta a la persona y, si acepta, lo compila y lo carga.
//
// Sin pantalla (-p, y por tanto en los agentes encargados) no hay a quién preguntar: no se ofrece.
import { option } from "../common";
import { line, field, chomp } from "../views";

let offered: boolean = true;

@dlexport("plugin_info") function info(): string { return "tool-plugin\ntool:plugin\ntool:plugin: propone un plugin; siempre lo decide la persona"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  offered = option(options, "headless", "") != "1";
  return ok("");
}

@dlexport("plugin_schema") function schema(): string {
  if (offered == false) return "";
  return "{\"name\":\"plugin\",\"description\":\"Amplía o cambia este mismo programa (pro-agent) con un plugin tuyo: un panel, una ventana, una orden /nueva, una herramienta. Úsala solo si el usuario lo pide. Primero lee la guía con show=guide: están en Estatic, un dialecto de TypeScript con diferencias. Después manda name y code (el fichero entero), o name, oldText y newText para cambiar lo último que mandaste o lo instalado. Se comprueba, se enseña al usuario y solo se instala si acepta; si hay errores, vuelven aquí para que los corrijas.\",\"parameters\":{\"type\":\"object\",\"properties\":{\"show\":{\"type\":\"string\",\"description\":\"guide, o el nombre de un plugin (git, models, voice… o uno instalado) para leer su código\"},\"name\":{\"type\":\"string\",\"description\":\"minúsculas, dígitos y guiones\"},\"code\":{\"type\":\"string\"},\"oldText\":{\"type\":\"string\",\"description\":\"texto exacto, una sola vez\"},\"newText\":{\"type\":\"string\"}}}}";
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (offered == false) return err<string>("sin pantalla no se pueden proponer plugins: nadie puede aceptarlos");
  if (field(payload, "show").length > 0) return ok("plugin\n" + payload);
  if (field(payload, "name").length == 0) return err<string>("falta name (o show=guide para leer la guía)");
  if (field(payload, "code").length == 0 && field(payload, "oldText").length == 0) return err<string>("falta code, o bien oldText y newText");
  return ok("plugin\n" + payload);
}

// Es lo que la persona revisa antes de aceptar: no puede ocultar nada de la llamada.
@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (surface != "terminal") return ok("");
  if (field(payload, "show").length > 0) return ok(line("title", "plugin " + field(payload, "show") + " (leer)"));
  const code: string = field(payload, "code");
  const title: string = line("title", "plugin " + field(payload, "name"));
  if (code.length > 0) return ok(title + line("add", chomp(code)));
  return ok(title + line("del", chomp(field(payload, "oldText"))) + line("add", chomp(field(payload, "newText"))));
}
