// Una lista para elegir con las flechas (o pulsando, en la web), en el sitio de la entrada.
import { View, theme, useKey, useScreenSize, visibleWidth, FILL, Box, Column, Fit, Pressable, Row, Text } from "easy-ui/ui";
import { Option, options, position, choiceTitle, moveChoice, takeChoice } from "../choice";
import { runCommand } from "../commands";
import { clase } from "../estilos";

export function Eleccion(): View {
  useKey("up", () => { moveChoice(-1); });
  useKey("down", () => { moveChoice(1); });
  useKey("enter", () => { runCommand(takeChoice()); });
  const [columns, height] = useScreenSize();
  const all: Option[] = options.get();
  const at: number = position.get();
  // Si no caben todas, las de alrededor de la elegida.
  const rows: number = Math.max(3, height - 12);
  const first: number = Math.max(0, Math.min(at - Math.floor(rows / 2), all.length - rows));
  const widest: number = all.reduce((most: number, o: Option): number => Math.max(most, visibleWidth(o.label)), 0);
  return Box({ width: FILL, focused: true, title: choiceTitle.get(), footer: "↑↓ mueve · enter elige · esc cierra", style: clase("eleccion") },
    Column({ width: FILL },
      ...all.slice(first, first + rows).map((o: Option, i: number): View =>
        Pressable(() => { choose(first + i, o.command); }, Opcion(o, first + i == at, Math.min(widest, 24))))));
}

// Puede haber cambiado la lista mientras se pulsaba.
function choose(at: number, command: string): void {
  const all: Option[] = options.peek();
  if (at >= all.length || all[at].command != command) return;
  position.set(at);
  runCommand(takeChoice());
}

function Opcion(o: Option, chosen: boolean, label: number): View {
  const t = theme();
  return Row({ gap: 2, style: clase(chosen ? "opcion elegida" : "opcion") },
    Fit({ width: label + 2 }, Text(`${chosen ? "›" : " "} ${o.label}`, { color: chosen ? t.primary : t.fg, bold: chosen })),
    Fit({ width: FILL }, Text(o.detail, { color: t.muted })));
}
