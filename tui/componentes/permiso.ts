// La pregunta antes de escribir o ejecutar.
import { theme, Text } from "easy-tui/react";
import { fitWidth } from "easy-tui/lib/ansi";
import { Llamada } from "./llamada";
import { Icono } from "./icono";

export interface PermisoProps { tool: string; args: string; icon: string; width: number; rows: number; }

export function Permiso(props: PermisoProps): string[] {
  const t = theme();
  const inner: number = props.width - 3;
  const call: string[] = Llamada(props.tool, props.args, inner - 2);
  const more: string = "  … " + numberToString(call.length - props.rows) + " líneas más (ctrl+o para verlas)";
  const none: string[] = [];
  const parts: string[][] = [
    Text("¿Permitir " + props.tool + "?", { color: t.warning, bold: true }),
    call.slice(0, props.rows).map((line: string) => "  " + line),
    call.length > props.rows ? Text(more, { color: t.warning }) : none,
    Text("[y] sí  [a] siempre  [n] no  [esc] cancelar", { color: t.subtle })
  ];
  const lines: string[] = parts.flat();
  const icon: string = Icono(props.icon);
  return lines.map((line: string, i: number) => (i == 0 ? " " + icon + " " : "   ") + fitWidth(line, inner));
}
