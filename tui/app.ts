// El componente raíz: reparte la pantalla y atiende el teclado.
import { useFocus, useTerminalSize, useUnmount, requestRender, Column, Key } from "easy-tui/react";
import { TextInput } from "easy-tui/lib/widgets/input";
import { Conversacion } from "./componentes/conversacion";
import { Permiso } from "./componentes/permiso";
import { Entrada } from "./componentes/entrada";
import { Estado, Pie } from "./componentes/estado";
import { iconState } from "./componentes/icono";
import { runCommand } from "./commands";
import { submit, abort, answerConfirmation, currentPhase, pendingTool, pendingArguments, inputTokens, outputTokens, queuedCount } from "./agent";
import { callService } from "./registry";
import { cancelProcess } from "./proc";

let editor: TextInput = new TextInput("escribe una petición o /help", "");
let pendingLines: string[] = [];
let history: string[] = [];
let historyPos: number = 0;
let scroll: number = 0;
let expanded: boolean = false;
let page: number = 10;
let project: string = "";

export function setProject(path: string): void { project = path; }

function send(): void {
  const typed: string = editor.value;
  if (typed.endsWith("\\")) {
    pendingLines.push(typed.substring(0, typed.length - 1));
    editor.clear();
    return;
  }
  let all: string = typed;
  if (pendingLines.length > 0) all = pendingLines.join("\n") + "\n" + typed;
  if (all.trim().length == 0) return;
  editor.clear();
  pendingLines = [];
  history.push(typed);
  historyPos = history.length;
  scroll = 0;
  if (all.startsWith("/")) runCommand(all.trim());
  else submit(all);
}

function recall(delta: number): void {
  const next: number = historyPos + delta;
  if (next < 0 || next > history.length) return;
  historyPos = next;
  editor.setValue(next == history.length ? "" : history[next]);
}

function handleKey(k: Key): boolean {
  requestRender();
  if (k.ctrl && k.name == "o") { expanded = !expanded; return true; }
  if (k.name == "pageup") { scroll = scroll + page; return true; }
  if (k.name == "pagedown") { scroll = Math.max(0, scroll - page); return true; }
  if (k.name == "escape") {
    const queued: string = abort();
    if (queued.length > 0) editor.setValue(queued);
    return true;
  }
  if (currentPhase() == "confirm") {
    if (k.name == "char" && (k.ch == "y" || k.ch == "s")) answerConfirmation("y");
    else if (k.name == "char" && k.ch == "a") answerConfirmation("a");
    else if (k.name == "char" && k.ch == "n") answerConfirmation("n");
    return true;
  }
  if (k.alt && k.name == "char" && (k.ch == "\r" || k.ch == "\n")) {
    pendingLines.push(editor.value);
    editor.clear();
    return true;
  }
  if (k.name == "enter") { send(); return true; }
  if (k.name == "up") { recall(-1); return true; }
  if (k.name == "down") { recall(1); return true; }
  editor.handleKey(k);
  return true;
}

export function App(): string[] {
  const [width, height] = useTerminalSize();
  useFocus(handleKey);
  useUnmount(() => { cancelProcess(); });
  const phase: string = currentPhase();
  const model = callService("llm:model", "");
  page = Math.max(1, height - 8);
  const icon: string = iconState(phase, pendingTool(), editor.value);
  const rows: number = expanded ? Math.max(3, height - 8) : 6;

  // Abajo va la pregunta de permiso o el recuadro para escribir.
  const bottom: string[] = phase == "confirm"
    ? Permiso({ tool: pendingTool(), args: pendingArguments(), icon: icon, width: width, rows: rows })
    : Entrada({ pending: pendingLines, box: editor.viewBox(width - 3, true, ""), icon: icon, width: width });

  return Column({},
    Conversacion({ width: width, height: Math.max(1, height - bottom.length - 2), scroll: scroll, expanded: expanded }),
    Estado({ phase: phase, tool: pendingTool(), queued: queuedCount(), scrolled: scroll > 0, width: width }),
    bottom,
    Pie({ project: project, model: model.isOk() ? model.value() : "?", input: inputTokens(), output: outputTokens(), width: width }));
}
