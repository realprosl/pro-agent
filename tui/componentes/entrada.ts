// El recuadro donde se escribe, con el icono a la izquierda y, encima, las
// líneas ya escritas de un mensaje de varias. Guarda el historial.
import { theme, useState, useKey, Box, Column, Row, Text, TextInput } from "easy-tui/react";
import { Margen } from "./icono";
import { runCommand } from "../commands";
import { submit } from "../agent";

export interface EntradaProps {
  draft: string;
  onChange: (value: string) => void;
  onSend: () => void;
  icon: string;
  width: number;
}

export function Entrada(props: EntradaProps): string[] {
  const [pending, setPending] = useState(noLines());
  const [history, setHistory] = useState(noLines());
  const [position, setPosition] = useState(0);
  const draft: string = props.draft;
  const onChange = props.onChange;
  const onSend = props.onSend;

  // Pasa lo escrito a las líneas de arriba y vacía el campo.
  const newLine = (line: string) => {
    setPending([pending, [line]].flat());
    onChange("");
  };
  const send = (typed: string) => {
    if (typed.endsWith("\\")) {
      newLine(typed.substring(0, typed.length - 1));
      return;
    }
    const all: string = pending.length > 0 ? pending.join("\n") + "\n" + typed : typed;
    if (all.trim().length == 0) return;
    onChange("");
    setPending(noLines());
    setHistory([history, [typed]].flat());
    setPosition(history.length + 1);
    onSend();
    if (all.startsWith("/")) runCommand(all.trim());
    else submit(all);
  };
  const recall = (delta: number) => {
    const next: number = position + delta;
    if (next < 0 || next > history.length) return;
    setPosition(next);
    onChange(next == history.length ? "" : history[next]);
  };

  useKey("up", () => { recall(-1); });
  useKey("down", () => { recall(1); });
  // alt+enter llega como alt más el carácter de retorno.
  useKey("alt+\r", () => { newLine(draft); });
  useKey("alt+\n", () => { newLine(draft); });

  const t = theme();
  return Column({},
    Column({ width: props.width },
      ...pending.map((line: string) => Text("  " + line, { color: t.subtle }))),
    Row({ gap: 0 },
      // El icono va a la altura del texto (la línea central del recuadro).
      Column({}, Text("   "), Margen(props.icon)),
      Box({ width: props.width - 3, focused: true },
        TextInput({
          value: draft,
          onChange: onChange,
          onSubmit: send,
          width: props.width - 7,
          placeholder: "escribe una petición o /help"
        }))));
}

function noLines(): string[] {
  const none: string[] = [];
  return none;
}
