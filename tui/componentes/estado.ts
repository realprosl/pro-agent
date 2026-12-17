// La línea de estado (qué está haciendo) y el pie.
import { theme, Text, useAnimation } from "easy-tui/react";
import { Ancho } from "./ancho";

export interface EstadoProps { phase: string; tool: string; queued: number; scrolled: boolean; width: number; }

function Actividad(props: EstadoProps): string {
  if (props.phase != "model" && props.phase != "tool") return "";
  const frames: string[] = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
  const frame: string = frames[Math.floor(useAnimation() / 80) % frames.length];
  const doing: string = props.phase == "model" ? " pensando" : " ejecutando " + props.tool;
  const queue: string = props.queued > 0 ? " · " + numberToString(props.queued) + " en cola" : "";
  return frame + doing + " · esc cancela" + queue;
}

export function Estado(props: EstadoProps): string[] {
  const value: string = Actividad(props) + (props.scrolled ? "  ↑ desplazado (pgdn baja)" : "");
  return Ancho(props.width, Text(value, { color: theme().primary }));
}

export interface PieProps { project: string; model: string; input: number; output: number; width: number; }

export function Pie(props: PieProps): string[] {
  const value: string = props.project + " · " + props.model + " · ↑" + numberToString(props.input) + " ↓" + numberToString(props.output) + " tokens";
  return Ancho(props.width, Text(value, { color: theme().subtle }));
}
