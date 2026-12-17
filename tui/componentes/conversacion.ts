// La conversación: solo monta los mensajes que se ven y guarda sus líneas para
// no rehacerlas en cada frame.
import { fitWidth } from "easy-tui/lib/ansi";
import { entryCount, entryKind, entryText, screenVersion } from "../state";
import { Mensaje } from "./mensaje";

export interface ConversacionProps { width: number; height: number; scroll: number; expanded: boolean; }

let cached: string[][] = [];
let keys: string[] = [];

function lines(i: number, width: number, expanded: boolean): string[] {
  const value: string = entryText(i);
  const key: string = numberToString(screenVersion()) + ":" + numberToString(width) + ":" + numberToString(value.length) + ":" + (expanded ? "1" : "0");
  while (cached.length <= i) { const none: string[] = []; cached.push(none); keys.push(""); }
  if (keys[i] != key) {
    cached[i] = Mensaje({ kind: entryKind(i), value: value, width: width, expanded: expanded });
    keys[i] = key;
  }
  return cached[i];
}

// `height` líneas, `scroll` líneas por encima del final.
export function Conversacion(props: ConversacionProps): string[] {
  const count: number = entryCount();
  if (cached.length > count) { cached = []; keys = []; }

  // De abajo arriba, hasta llenar lo que se ve.
  const blocks: string[][] = [];
  let total: number = 0;
  for (let i = count - 1; i >= 0 && total < props.height + props.scroll; i--) {
    const block: string[] = lines(i, props.width, props.expanded);
    blocks.unshift(block);
    total = total + block.length;
  }
  const all: string[] = blocks.flat();
  const end: number = Math.max(Math.min(props.height, all.length), Math.min(all.length, props.height + props.scroll));
  const shown: string[] = all.slice(all.length - end, all.length - end + Math.min(props.height, end));
  const out: string[] = shown.map((line: string) => fitWidth(line, props.width));
  while (out.length < props.height) out.push(" ".repeat(props.width));
  return out;
}
