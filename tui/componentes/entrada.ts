// El recuadro donde se escribe, con el icono a la izquierda y, encima, las
// líneas ya escritas de un mensaje de varias y lo que se puede poner. Guarda el historial.
import { View, component, PastedFile, theme, useSignal, useKey, usePaste, useFiles, FilePicker, visibleWidth, FILL, Box, Column, Row, Text, TextInput, Empty } from "easy-ui/ui";
import { useMainWidth } from "../subagents";
import { clase, enWeb } from "../estilos";
import { sliceVisible } from "easy-ui/lib/ansi";
import { IconoEstado } from "./icono";
import { runCommand } from "../commands";
import { submit } from "../agent";
import { Attachment, attached, askInput, dropLastAttachment, takeAttachments } from "../attachments";
import { above, draft, scroll, insertText, projectPath } from "../ui";
import { modelName } from "../registry";
import { accept, hideFor, moveSuggestion } from "../completion";
import { Sugerencias, Tabulador } from "./sugerencias";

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
  // Con la lista abierta, enter es para lo marcado: puede que solo haya que escribirlo.
  const enter = (typed: string) => {
    const text: string = accept(typed);
    if (text.length > 0 || typed.length == 0) send(text);
  };
  const recall = (delta: number) => {
    const past: string[] = history.peek();
    const next: number = position.peek() + delta;
    if (next < 0 || next > past.length) return;
    position.set(next);
    const text: string = next == past.length ? "" : past[next];
    // Recorriendo el historial, las flechas siguen siendo suyas.
    hideFor(text);
    draft.set(text);
  };

  useKey("up", () => { if (moveSuggestion(-1) == false) recall(-1); });
  useKey("down", () => { if (moveSuggestion(1) == false) recall(1); });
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
  // En la web: lo pegado, soltado o elegido llega ya guardado en este equipo, y se trata como
  // en el terminal un fichero soltado: una imagen se adjunta y lo demás pasa a @ruta.
  useFiles((files: PastedFile[]) => { for (const file of files) askInput("input:paste", file.path); });
  useKey("ctrl+x", () => { dropLastAttachment(); });

  const model: string = modelName.get();
  return Column({ width: FILL },
    Adjuntos(attached.get()),
    component("sugerencias", () => Sugerencias(send)),
    ...above.get().map((line: string): View => Text(`    ${line}`, { color: theme().muted })),
    Box({ width: FILL, focused: true, title: enWeb() ? model : cabecera(model, projectPath(), width - 6), footer: enWeb() ? projectPath() : "", style: clase("entrada") },
      Row({ gap: 0 },
        IconoEstado(),
        TextInput({ bind: draft, onSubmit: enter, placeholder: "escribe una petición o /help" }),
        FilePicker({}, Text("📎", { style: clase("clip") })))),
    component("tabulador", Tabulador));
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
