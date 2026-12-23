// El reparto a mano de la pantalla del terminal: depende de cuántas líneas ocupan los hijos, y eso
// solo se sabe al pintar.
import { View, host, painted } from "easy-ui/ui";
import { fitWidth } from "easy-ui/lib/ansi";
import { scroll as subido } from "../ui";

/** Lo que se deja libre a la derecha de la conversación para su barra. */
export const barWidth: number = 1;

/** Las `room` líneas que se ven de una conversación, `up` antes del final, con una barra que dice por dónde va. */
export function ventanaDe(lines: string[], room: number, up: number, width: number): string[] {
  const over: number = Math.max(0, lines.length - room);
  // No se sube más allá del principio. Se está pintando: se corrige después.
  if (up > over) setTimeout(() => { subido.set(Math.min(subido.peek(), over)); }, 0);
  const first: number = Math.max(0, over - up);
  const thumb: number = Math.max(1, Math.floor(room * room / Math.max(1, lines.length)));
  const from: number = over == 0 ? 0 : Math.round((room - thumb) * first / over);
  const out: string[] = [];
  for (let i = 0; i < room; i++) {
    const line: string = fitWidth(first + i < lines.length ? lines[first + i] : "", width - barWidth);
    const here: boolean = over > 0 && i >= from && i < from + thumb;
    out.push(line + (here ? "\x1b[38;2;100;116;139m┃\x1b[39m" : " "));
  }
  return out;
}

export interface MarcoProps { width: number; height: number; scroll: number; }

// `abajo` ocupa lo que necesite y `arriba` el resto: se ve su final, o `scroll`
// líneas antes.
export function Marco(props: MarcoProps, arriba: View, abajo: View): View {
  const width: number = props.width;
  const height: number = props.height;
  const scroll: number = props.scroll;
  return host([arriba, abajo], (me: View) => {
    let self: View = me;
    const top = painted(self.children[0]);
    const bottom = painted(self.children[1]);
    const room: number = Math.max(1, height - bottom.lines.length);
    let out: string[] = ventanaDe(top.lines, room, scroll, width);
    for (let i = 0; i < bottom.lines.length; i++) out.push(bottom.lines[i]);
    self.lines = out;
    self.width = width;
  });
}
