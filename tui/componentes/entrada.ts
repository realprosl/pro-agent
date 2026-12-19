// El recuadro donde se escribe, con el icono a la izquierda y, encima, las
// líneas ya escritas de un mensaje de varias. Guarda el historial.
import { View, theme, useSignal, useKey, useTerminalSize, Box, Column, Row, Text, TextInput } from "easy-tui/tui";
import { Margen } from "./icono";
import { runCommand } from "../commands";
import { submit } from "../agent";
import { draft, scroll } from "../ui";

const noLines: string[] = [];

export function Entrada(): View {
  const [width, height] = useTerminalSize();
  const pending = useSignal<string[]>(noLines);
  const history = useSignal<string[]>(noLines);
  const position = useSignal<number>(0);

  // Pasa lo escrito a las líneas de arriba y vacía el campo.
  const newLine = (line: string) => {
    pending.set([...pending.peek(), line]);
    draft.set("");
  };
  const send = (typed: string) => {
    if (typed.endsWith("\\")) {
      newLine(typed.substring(0, typed.length - 1));
      return;
    }
    const all: string = [...pending.peek(), typed].join("\n");
    if (all.trim().length == 0) return;
    history.set([...history.peek(), typed]);
    position.set(history.peek().length);
    pending.set(noLines);
    draft.set("");
    scroll.set(0);
    if (all.startsWith("/")) runCommand(all.trim());
    else submit(all);
  };
  const recall = (delta: number) => {
    const past: string[] = history.peek();
    const next: number = position.peek() + delta;
    if (next < 0 || next > past.length) return;
    position.set(next);
    draft.set(next == past.length ? "" : past[next]);
  };

  useKey("up", () => { recall(-1); });
  useKey("down", () => { recall(1); });
  // alt+enter llega como alt más el carácter de retorno.
  useKey("alt+\r", () => { newLine(draft.peek()); });
  useKey("alt+\n", () => { newLine(draft.peek()); });

  return Column({ width: width },
    ...pending.get().map((line: string): View => Text(`  ${line}`, { color: theme().subtle })),
    Row({ gap: 0, valign: "middle" },
      Margen(),
      Box({ width: width - 3, focused: true },
        TextInput({ bind: draft, onSubmit: send, width: width - 7, placeholder: "escribe una petición o /help" }))));
}
