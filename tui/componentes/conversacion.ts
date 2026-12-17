// La conversación: solo monta los mensajes que se ven y guarda sus líneas para
// no rehacerlas en cada frame.
import { Column } from "easy-tui/react";
import { blank } from "easy-tui/lib/layout";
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
    // Se ajusta al ancho aquí, una sola vez, y no en cada frame.
    cached[i] = Column({ width: width }, Mensaje({ kind: entryKind(i), value: value, width: width, expanded: expanded }));
    keys[i] = key;
  }
  return cached[i];
}

// `height` líneas, `scroll` líneas por encima del final.
export function Conversacion(props: ConversacionProps): string[] {
  const count: number = entryCount();
  if (cached.length > count) { cached = []; keys = []; }

  // De abajo arriba, hasta llenar lo que se ve.
  let first: number = count;
  let total: number = 0;
  while (first > 0 && total < props.height + props.scroll) {
    first = first - 1;
    total = total + lines(first, props.width, props.expanded).length;
  }
  const all: string[] = cached.slice(first, count).flat();
  const end: number = Math.max(Math.min(props.height, all.length), Math.min(all.length, props.height + props.scroll));
  const shown: string[] = all.slice(all.length - end, all.length - end + Math.min(props.height, end));
  return Column({},
    shown,
    blank(props.width, props.height - shown.length));
}
