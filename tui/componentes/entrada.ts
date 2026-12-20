// El recuadro donde se escribe, con el icono a la izquierda y, encima, las
// líneas ya escritas de un mensaje de varias. Guarda el historial.
import { View, theme, useSignal, useKey, usePaste, visibleWidth, Box, Column, Row, Text, TextInput, Empty } from "easy-tui/tui";
import { useMainWidth } from "../subagents";
import { sliceVisible } from "easy-tui/lib/ansi";
import { IconoEstado } from "./icono";
import { runCommand } from "../commands";
import { submit } from "../agent";
import { Attachment, attached, askInput, dropLastAttachment, takeAttachments } from "../attachments";
import { above, draft, scroll, insertText, projectPath } from "../ui";
import { modelName } from "../registry";

const noLines: string[] = [];

export function Entrada(): View {
  const width: number = useMainWidth();
  const history = useSignal<string[]>(noLines);
  const position = useSignal<number>(0);

  // Pasa lo escrito a las líneas de arriba y vacía el campo.
  const newLine = (line: string) => {
    above.set([...above.peek(), line]);
    draft.set("");
  };
  const send = (typed: string) => {
    if (typed.endsWith("\\")) {
      newLine(typed.substring(0, typed.length - 1));
      return;
    }
    const all: string = [...above.peek(), typed].join("\n");
    if (all.trim().length == 0 && attached.peek().length == 0) return;
    history.set([...history.peek(), typed]);
    position.set(history.peek().length);
    above.set(noLines);
    draft.set("");
    scroll.set(0);
    if (all.startsWith("/")) runCommand(all.trim());
    else submit(all.trim().length == 0 ? "Mira lo adjunto." : all, takeAttachments(all));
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

  // Lo pegado: primero el plugin (¿una ruta?, ¿un texto enorme?); si tiene varias
  // líneas, aquí; y si no, el campo lo mete donde esté el cursor.
  usePaste((text: string): boolean => {
    if (askInput("input:paste", text)) return true;
    if (text.trimEnd().includes("\n") == false) return false;
    insertText(text);
    return true;
  });
  useKey("ctrl+v", () => { askInput("input:clipboard", ""); });
  useKey("ctrl+x", () => { dropLastAttachment(); });

  return Column({ width: width },
    Adjuntos(attached.get()),
    ...above.get().map((line: string): View => Text(`    ${line}`, { color: theme().muted })),
    Box({ width: width, focused: true, title: cabecera(modelName.get(), projectPath(), width - 6) },
      Row({ gap: 0 },
        IconoEstado(),
        TextInput({ bind: draft, onSubmit: send, width: width - 6, placeholder: "escribe una petición o /help" }))));
}

// Lo que va en el borde de arriba: el modelo a la izquierda y la carpeta a la
// derecha, recortada por delante (interesa el final) o fuera si no caben.
function cabecera(model: string, folder: string, width: number): string {
  const room: number = width - visibleWidth(model) - 4;
  if (room < 8) return model;
  const size: number = visibleWidth(folder);
  const path: string = size <= room ? folder : "…" + sliceVisible(folder, size - room + 1, size);
  return `${model} ${"─".repeat(width - visibleWidth(model) - visibleWidth(path) - 2)} ${path}`;
}

function Adjuntos(files: Attachment[]): View {
  if (files.length == 0) return Empty();
  return Column({},
    ...files.map((file: Attachment): View => Text(`  ▣ ${file.name}`, { color: theme().accent })),
    Text("    ctrl+x quita el último", { color: theme().muted }));
}
