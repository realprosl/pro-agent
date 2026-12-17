// El recuadro donde se escribe, con el icono a la izquierda y, encima, las
// líneas ya escritas de un mensaje de varias.
import { theme, Column, Row, Text } from "easy-tui/react";
import { Margen } from "./icono";
import { Ancho } from "./ancho";

export interface EntradaProps { pending: string[]; box: string[]; icon: string; width: number; }

export function Entrada(props: EntradaProps): string[] {
  const t = theme();
  return Column({},
    Ancho(props.width,
      ...props.pending.map((line: string) => Text("  " + line, { color: t.subtle }))),
    Row({ gap: 0 },
      // El icono va a la altura del texto (la línea central del recuadro).
      Column({}, Text("   "), Margen(props.icon)),
      props.box));
}
