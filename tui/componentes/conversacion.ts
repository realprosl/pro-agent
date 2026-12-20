// La conversación. Cada mensaje es un componente: al llegar un trozo de
// respuesta solo se rehace el último.
import { View, component, useScreenSize, Column, FILL } from "easy-ui/ui";
import { entries, Entry } from "../state";
import { scroll } from "../ui";
import { conversacion, enWeb } from "../estilos";
import { Mensaje } from "./mensaje";

// En la web se puede subir con el ratón: van los últimos mensajes, quepan o no.
const enPagina: number = 400;

export function Conversacion(): View {
  const [columns, height] = useScreenSize();
  // Un mensaje ocupa al menos una línea: con estos basta para llenar lo que se ve.
  const visible: Entry[] = entries.get().slice(-(enWeb() ? enPagina : height + scroll.get()));
  return Column({ width: FILL, style: conversacion },
    ...visible.map((entry: Entry): View => component(`${entry.id}`, () => Mensaje(entry))));
}
