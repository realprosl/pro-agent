// Ajusta sus hijos a `width` columnas: recorta lo que sobra y rellena lo que falta.
import { Column } from "easy-tui/react";
import { fitWidth } from "easy-tui/lib/ansi";

export function Ancho(width: number, ...children: string[][]): string[] {
  // Column iguala las líneas a la más larga: ese relleno se quita antes de
  // ajustar, o las líneas cortas saldrían recortadas con «…».
  return Column({}, ...children).map((line: string) => fitWidth(line.trimEnd(), width));
}
