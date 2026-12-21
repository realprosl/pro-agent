// Las piezas que pintan a mano, porque dependen de cuántas líneas ocupan sus
// hijos, y eso solo se sabe al pintar. El resto se compone.
import { View, host, painted, padded, theme, visibleWidth, Column, FILL } from "easy-ui/ui";
import { clase, enWeb } from "../estilos";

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

export interface RecortadoProps { max: number; before: string; after: string; warn: boolean; }

// Las primeras `max` líneas del hijo y, si sobran, una que dice cuántas quedan. En la web se ve
// todo, con su propio desplazamiento.
export function Recortado(props: RecortadoProps, child: View): View {
  if (enWeb()) return Column({ width: FILL, style: clase("recortado") }, child);
  const p: RecortadoProps = props;
  const t = theme();
  const style: string = p.warn ? "" + t.warning : "\x1b[3m" + t.muted;
  return host([child], (me: View) => {
    let self: View = me;
    const inner = painted(self.children[0]);
    const extra: number = inner.lines.length - p.max;
    if (extra <= 0) { self.lines = inner.lines; self.width = inner.width; return; }
    const after: string = extra == 1 ? p.after.replace("líneas", "línea") : p.after;
    const note: string = `${p.before}${extra} ${after}`;
    const width: number = Math.max(inner.width, visibleWidth(note));
    const pad = (line: string, used: number): string => line + " ".repeat(Math.max(0, width - used));
    self.width = width;
    self.lines = [...inner.lines.slice(0, p.max).map((line: string): string => pad(line, inner.width)), pad(`${style}${note}\x1b[0m`, visibleWidth(note))];
  });
}

// El hijo con `bar` delante de cada línea: lo que responde una herramienta, una cita.
export function Margen(bar: string, child: View): View {
  if (enWeb()) return Column({ width: FILL, style: clase("margen") }, child);
  const size: number = visibleWidth(bar);
  const before: string = "" + theme().muted + bar + "\x1b[0m";
  const made = host([child], (me: View) => {
    let self: View = me;
    const inner = painted(self.children[0]);
    self.width = inner.width + size;
    self.lines = inner.lines.map((line: string): string => before + line);
  });
  padded(made, size);
  return made;
}
