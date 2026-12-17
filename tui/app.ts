// El componente raíz: reparte la pantalla y sus atajos generales.
import { component, keepAlive, useState, useKey, useTerminalSize, useUnmount, Column } from "easy-tui/react";
import { Conversacion } from "./componentes/conversacion";
import { Permiso } from "./componentes/permiso";
import { Entrada } from "./componentes/entrada";
import { Estado, Pie } from "./componentes/estado";
import { iconState } from "./componentes/icono";
import { abort, currentPhase, pendingTool, pendingArguments, inputTokens, outputTokens, queuedCount } from "./agent";
import { callService } from "./registry";
import { cancelProcess } from "./proc";

let project: string = "";

export function setProject(path: string): void { project = path; }

export function App(): string[] {
  const [width, height] = useTerminalSize();
  const [draft, setDraft] = useState("");
  const [scroll, setScroll] = useState(0);
  const [expanded, setExpanded] = useState(false);
  useUnmount(() => { cancelProcess(); });
  const page: number = Math.max(1, height - 8);

  useKey("ctrl+o", () => { setExpanded(!expanded); });
  useKey("pageup", () => { setScroll(scroll + page); });
  useKey("pagedown", () => { setScroll(Math.max(0, scroll - page)); });
  useKey("escape", () => {
    const queued: string = abort();
    if (queued.length > 0) setDraft(queued);
  });

  const phase: string = currentPhase();
  const model = callService("llm:model", "");
  const icon: string = iconState(phase, pendingTool(), draft);
  const rows: number = expanded ? Math.max(3, height - 8) : 6;

  // Abajo va la pregunta de permiso o el recuadro para escribir. La entrada
  // usa keepAlive para conservar el historial mientras se pregunta.
  const bottom: string[] = phase == "confirm"
    ? component("permiso", () => Permiso({ tool: pendingTool(), args: pendingArguments(), icon: icon, width: width, rows: rows }))
    : keepAlive("entrada", () => Entrada({
        draft: draft,
        onChange: (value: string) => { setDraft(value); },
        onSend: () => { setScroll(0); },
        icon: icon,
        width: width
      }));

  return Column({},
    Conversacion({ width: width, height: Math.max(1, height - bottom.length - 2), scroll: scroll, expanded: expanded }),
    Estado({ phase: phase, tool: pendingTool(), queued: queuedCount(), scrolled: scroll > 0, width: width }),
    bottom,
    Pie({ project: project, model: model.isOk() ? model.value() : "?", input: inputTokens(), output: outputTokens(), width: width }));
}
