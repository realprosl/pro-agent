// El reparto a mano de la pantalla del terminal: depende de cuántas líneas ocupan los hijos, y eso
// solo se sabe al pintar.
import { View, host, painted } from "easy-ui/ui";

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
    const first: number = Math.max(0, top.lines.length - room - scroll);
    const blank: string = " ".repeat(width);
    let out: string[] = [];
    for (let i = 0; i < room; i++) out.push(first + i < top.lines.length ? top.lines[first + i] : blank);
    for (let i = 0; i < bottom.lines.length; i++) out.push(bottom.lines[i]);
    self.lines = out;
    self.width = width;
  });
}
