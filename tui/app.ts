// El componente raíz: reparte la pantalla y atiende el teclado.
import { useFocus, useTerminalSize, useAnimation, useUnmount, requestRender, theme, Key } from "easy-tui/react";
import { TextInput } from "easy-tui/lib/widgets/input";
import { text } from "easy-tui/lib/widgets/text";
import { fitWidth } from "easy-tui/lib/ansi";
import { conversation, confirmation } from "./views";
import { Icono, iconState } from "./icono";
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
  const t = theme();
  const phase: string = currentPhase();
  const model = callService("llm:model", "");
  page = Math.max(1, height - 8);

  const bottom: string[] = [];
  const icon: string = Icono(iconState(phase, pendingTool(), editor.value));
  if (phase == "confirm") {
    const rows: number = expanded ? Math.max(3, height - 8) : 6;
    const lines: string[] = confirmation(pendingTool(), pendingArguments(), width - 3, rows);
    for (let i = 0; i < lines.length; i++) bottom.push((i == 0 ? " " + icon + " " : "   ") + lines[i]);
  } else {
    for (const line of pendingLines) bottom.push(fitWidth(text("  " + line, { color: t.subtle }), width));
    // El icono va a la izquierda del recuadro, a la altura del texto.
    const box: string[] = editor.viewBox(width - 3, true, "");
    for (let i = 0; i < box.length; i++) bottom.push((i == 1 ? " " + icon + " " : "   ") + box[i]);
  }

  let status: string = "";
  if (phase == "model" || phase == "tool") {
    const frames: string[] = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
    const frame: number = Math.floor(useAnimation() / 80) % frames.length;
    status = frames[frame] + (phase == "model" ? " pensando" : " ejecutando " + pendingTool()) + " · esc cancela";
    if (queuedCount() > 0) status = status + " · " + numberToString(queuedCount()) + " en cola";
  }
  if (scroll > 0) status = status + "  ↑ desplazado (pgdn baja)";

  const footer: string = project + " · " + (model.isOk() ? model.value() : "?") + " · ↑" + numberToString(inputTokens()) + " ↓" + numberToString(outputTokens()) + " tokens";

  const room: number = Math.max(1, height - bottom.length - 2);
  const out: string[] = conversation(width, room, scroll, expanded);
  out.push(fitWidth(text(status, { color: t.primary }), width));
  for (const line of bottom) out.push(line);
  out.push(fitWidth(text(footer, { color: t.subtle }), width));
  return out;
}
