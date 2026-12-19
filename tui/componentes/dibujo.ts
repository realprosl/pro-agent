// Las dos piezas que pintan a mano, porque dependen de cuántas líneas ocupan sus
// hijos, y eso solo se sabe al pintar. El resto se compone.
import { View, host, painted, theme, visibleWidth } from "easy-tui/tui";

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

export interface RecortadoProps { width: number; max: number; before: string; after: string; warn: boolean; }

// Las primeras `max` líneas del hijo y, si sobran, una que dice cuántas quedan.
export function Recortado(props: RecortadoProps, child: View): View {
  const p: RecortadoProps = props;
  const t = theme();
  const style: string = p.warn ? "" + t.warning : "\x1b[3m" + t.muted;
  return host([child], (me: View) => {
    let self: View = me;
    const inner = painted(self.children[0]);
    self.width = p.width;
    const pad = (line: string, used: number): string => line + " ".repeat(Math.max(0, p.width - used));
    const extra: number = inner.lines.length - p.max;
    const shown: string[] = extra > 0 ? inner.lines.slice(0, p.max) : inner.lines;
    let out: string[] = shown.map((line: string): string => pad(line, inner.width));
    if (extra > 0) {
      const after: string = extra == 1 ? p.after.replace("líneas", "línea") : p.after;
      const note: string = `${p.before}${extra} ${after}`;
      out.push(pad(`${style}${note}\x1b[0m`, visibleWidth(note)));
    }
    self.lines = out;
  });
}
