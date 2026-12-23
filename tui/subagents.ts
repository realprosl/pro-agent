// Los agentes encargados en esta conversación, para la barra lateral. Cada uno lleva sus
// propias señales: al avanzar solo se rehace su componente.
import { Signal, signal, useContext, useScreenSize } from "easy-ui/ui";
import { parseInt } from "estatic:number";
import { charStart } from "../common";
import { panelRows } from "./panels";
import { hasService, pluginsVersion } from "./registry";

export interface Subagent {
  id: number;
  title: string;
  log: Signal<string>;
  tools: Signal<number>;
  /** running | done | failed | cancelled */
  state: Signal<string>;
}

const nobody: Subagent[] = [];
export const subagents = signal<Subagent[]>(nobody);
export const sidebar = signal<boolean>(true);
let nextId: number = 0;

const maxLog: number = 8000;       // más que lo que cabe en la barra
/** Con menos columnas no hay barra: el que trabaja se ve encima de la entrada. */
export const minWidth: number = 80;

export function addSubagent(title: string): void {
  nextId = nextId + 1;
  const agent: Subagent = { id: nextId, title: title, log: signal<string>(""), tools: signal<number>(0), state: signal<string>("running") };
  subagents.set([...subagents.peek(), agent]);
}

// Solo trabaja el último.
function running(): Subagent[] { return subagents.peek().slice(-1).filter((a: Subagent): boolean => a.state.peek() == "running"); }

export function logSubagent(text: string, tool: boolean): void {
  for (const agent of running()) {
    const all: string = agent.log.peek() + text;
    agent.log.set(all.length <= maxLog ? all : all.substring(charStart(all, all.length - maxLog)));
    if (tool) agent.tools.set(agent.tools.peek() + 1);
  }
}

export function closeSubagent(state: string): void { for (const agent of running()) agent.state.set(state); }
export function clearSubagents(): void { subagents.set(nobody); }

// Columnas de la barra cuando hay algo que enseñar; 0 si no cabe o está oculta.
export function barWidth(columns: number): number {
  return columns < minWidth || sidebar.get() == false ? 0 : Math.min(50, Math.floor(columns / 3));
}

// Las que ocupa ahora.
export function sidebarWidth(columns: number): number {
  pluginsVersion.get();
  return (subagents.get().length > 0 && hasService("view:agents")) || panelRows("right") > 0 ? barWidth(columns) : 0;
}

// Lo que queda para la conversación y lo que va con ella.
export function useMainWidth(): number {
  // Con una matriz, el de su sitio (componentes/rejilla.ts).
  const given: string = useContext("width", "");
  if (given.length > 0) return parseInt(given);
  const [columns, rows] = useScreenSize();
  const side: number = sidebarWidth(columns);
  return side == 0 ? columns : columns - side - 1;
}
