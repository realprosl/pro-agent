// El sitio de la conversación: qué mensajes entran y cuáles se ven. Cómo es cada uno lo dice un plugin
// (view:message). Cada mensaje es un componente: al llegar un trozo de respuesta solo se rehace el último.
import { View, component, useScreenSize, Column, Empty, FILL } from "easy-ui/ui";
import { entries, Entry } from "../state";
import { expanded, scroll } from "../ui";
import { conversacion, enWeb } from "../estilos";
import { useMainWidth } from "../subagents";
import { hasService, pluginsVersion } from "../registry";
import { callView, fact, flag } from "../pieces";
import { barWidth } from "./marco";
import { Pieza, nothing } from "./pieza";

// En la web se puede subir con el ratón: van los últimos mensajes, quepan o no.
const enPagina: number = 400;

export function Conversacion(): View {
  pluginsVersion.get();
  if (hasService("view:message") == false) return Empty();
  const [columns, height] = useScreenSize();
  // Un mensaje ocupa al menos una línea: con estos basta para llenar lo que se ve.
  const visible: Entry[] = entries.get().slice(-(enWeb() ? enPagina : height + scroll.get()));
  return Column({ width: FILL, style: conversacion },
    ...visible.map((entry: Entry): View => component(`${entry.id}`, () => Mensaje(entry))));
}

function Mensaje(entry: Entry): View {
  const text: string = entry.text.get();
  return Pieza("view:message", useMainWidth() - (enWeb() ? 0 : barWidth), fact("kind", entry.kind) + fact("text", text) + fact("view", viewOf(entry.kind, text)) + flag("expanded", expanded.get()), nothing);
}

// Lo que enseña el plugin de esa herramienta ("nombre argumentos") o de esa orden ("servicio texto").
function viewOf(kind: string, text: string): string {
  if (kind != "tool" && kind != "command") return "";
  const space: number = text.indexOf(" ");
  return callView((kind == "tool" ? "tool:" : "") + text.substring(0, space), text.substring(space + 1));
}
