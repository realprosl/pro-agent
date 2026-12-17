// El recuadro donde se escribe, con el icono a la izquierda y, encima, las
// líneas ya escritas de un mensaje de varias.
import { theme, Text } from "easy-tui/react";
import { fitWidth } from "easy-tui/lib/ansi";
import { Icono } from "./icono";

export interface EntradaProps { pending: string[]; box: string[]; icon: string; width: number; }

export function Entrada(props: EntradaProps): string[] {
  const t = theme();
  const icon: string = Icono(props.icon);
  const above: string[] = props.pending.map((line: string) => Text("  " + line, { color: t.subtle })).flat();
  // El icono va a la altura del texto (la línea central del recuadro).
  const box: string[] = props.box.map((line: string, i: number) => (i == 1 ? " " + icon + " " : "   ") + line);
  return [above.map((line: string) => fitWidth(line, props.width)), box].flat();
}
