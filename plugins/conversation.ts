// La conversación: cómo se ve cada mensaje. El núcleo pide uno cada vez que cambia y los pone uno
// debajo de otro; qué trozo se ve al desplazarse es cosa suya.
import { Column } from "easy-ui/tui";
import { Payload, draw } from "../piece";
import { Mensaje } from "../vistas/mensaje";

@dlexport("plugin_info") function info(): string { return "conversation\nview:message\nview:message: la conversación"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> { return err<string>("servicio desconocido: " + service); }

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (service != "view:message") return ok("");
  const data: Payload = new Payload(payload);
  const kind: string = data.text("kind");
  const text: string = data.text("text");
  const records: string = data.text("view");
  const all: boolean = data.flag("expanded");
  if (surface == "html") return ok(draw(surface, () => Mensaje(kind, text, records, all)));
  const width: number = data.count("width");
  return ok(draw(surface, () => Column({ width: width }, Mensaje(kind, text, records, all))));
}
