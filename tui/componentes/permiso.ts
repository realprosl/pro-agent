// La pregunta antes de escribir o ejecutar.
import { theme, Column, Row, Text } from "easy-tui/react";
import { Llamada } from "./llamada";
import { Margen } from "./icono";
import { Ancho } from "./ancho";

export interface PermisoProps { tool: string; args: string; icon: string; width: number; rows: number; }

export function Permiso(props: PermisoProps): string[] {
  const t = theme();
  const inner: number = props.width - 3;
  const call: string[] = Llamada(props.tool, props.args, inner - 2);
  const none: string[] = [];
  return Row({ gap: 0 },
    Margen(props.icon),
    Ancho(inner,
      Text("¿Permitir " + props.tool + "?", { color: t.warning, bold: true }),
      Row({ gap: 0 }, Text("  "), call.slice(0, props.rows)),
      call.length > props.rows
        ? Text("  … " + numberToString(call.length - props.rows) + " líneas más (ctrl+o para verlas)", { color: t.warning })
        : none,
      Text("[y] sí  [a] siempre  [n] no  [esc] cancelar", { color: t.subtle })));
}
