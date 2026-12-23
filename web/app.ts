// pro-agent en el navegador: los mismos componentes que en el terminal, con otro reparto. Lo que
// tienen de suyo está en estilo.ts.
import { View, component, FILL, Column, Layers, Row } from "easy-ui/ui";
import { Conversacion } from "../tui/componentes/conversacion";
import { Paneles, Reparto, Ventana } from "../tui/componentes/paneles";
import { BarraLateral, AgenteEstrecho } from "../tui/componentes/barra";
import { Pieza, nothing } from "../tui/componentes/pieza";
import { fact } from "../tui/pieces";
import { Estado, Pie } from "../tui/componentes/estado";
import { Abajo, useAtajos } from "../tui/app";
import { projectPath } from "../tui/ui";
import { clase } from "../tui/estilos";

export function Pagina(): View {
  useAtajos();
  return Layers(
    Column({ width: FILL, style: clase("pagina") },
      component("cabecera", () => Pieza("view:header", 80, fact("folder", projectPath()), nothing)),
      Row({ gap: 0, style: clase("cuerpo") },
        Column({ width: FILL, style: clase("principal") },
          component("conversacion", Conversacion),
          component("reparto", Reparto),
          component("paneles", () => Paneles("bottom")),
          component("encargo", AgenteEstrecho),
          component("estado", Estado),
          component("abajo", Abajo),
          component("pie", Pie)),
        component("subagentes", BarraLateral))),
    component("ventana", Ventana));
}
