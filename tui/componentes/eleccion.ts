// Una lista para elegir con las flechas, en el sitio de la entrada.
import { View, theme, useKey, useTerminalSize, Box, Column, Row, Text, Empty } from "easy-tui/tui";
import { truncate, visibleWidth } from "easy-tui/lib/ansi";
import { useMainWidth } from "../subagents";
import { Option, options, position, choiceTitle, moveChoice, takeChoice } from "../choice";
import { runCommand } from "../commands";

export function Eleccion(): View {
  useKey("up", () => { moveChoice(-1); });
  useKey("down", () => { moveChoice(1); });
  useKey("enter", () => { runCommand(takeChoice()); });
  const [columns, height] = useTerminalSize();
  const width: number = useMainWidth();
  const all: Option[] = options.get();
  const at: number = position.get();
  // Si no caben todas, las de alrededor de la elegida.
  const rows: number = Math.max(3, height - 12);
  const first: number = Math.max(0, Math.min(at - Math.floor(rows / 2), all.length - rows));
  const widest: number = all.reduce((most: number, o: Option): number => Math.max(most, visibleWidth(o.label)), 0);
  return Box({ width: width, focused: true, title: choiceTitle.get(), footer: "↑↓ mueve · enter elige · esc cierra" },
    Column({},
      ...all.slice(first, first + rows).map((o: Option, i: number): View => Opcion(o, first + i == at, Math.min(widest, 24), width - 4))));
}

function Opcion(o: Option, chosen: boolean, label: number, width: number): View {
  const t = theme();
  const name: string = truncate(o.label, label);
  const room: number = width - label - 4;
  return Row({ gap: 2 },
    Text(`${chosen ? "›" : " "} ${name}${" ".repeat(label - visibleWidth(name))}`, { color: chosen ? t.primary : t.fg, bold: chosen }),
    room < 4 ? Empty() : Text(truncate(o.detail, room), { color: t.muted }));
}
