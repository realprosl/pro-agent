// La pregunta antes de escribir o ejecutar.
import { View, theme, useKey, useTerminalSize, Column, Row, Text } from "easy-tui/tui";
import { Llamada } from "./vista";
import { Margen } from "./icono";
import { Recortado } from "./dibujo";
import { answerConfirmation, pendingCall } from "../agent";
import { expanded } from "../ui";

export function Permiso(): View {
  // Los atajos solo existen mientras se ve la pregunta.
  useKey("y", () => { answerConfirmation("y"); });
  useKey("s", () => { answerConfirmation("y"); });
  useKey("a", () => { answerConfirmation("a"); });
  useKey("n", () => { answerConfirmation("n"); });
  const t = theme();
  const [width, height] = useTerminalSize();
  const call = pendingCall.get();
  const inner: number = width - 3;
  const rows: number = expanded.get() ? Math.max(3, height - 8) : 6;
  return Row({ gap: 0 },
    Margen(),
    Column({ width: inner },
      Text(`¿Permitir ${call.tool}?`, { color: t.warning, bold: true }),
      Recortado({ width: inner, max: rows, before: "  … ", after: "líneas más (ctrl+o para verlas)", warn: true },
        Row({ gap: 0 }, Text("  "), Llamada(call.tool, call.args, inner - 2))),
      Row({ gap: 2 },
        Tecla("y", "sí"),
        Tecla("a", `siempre ${call.tool} en esta sesión`),
        Tecla("n", "no"),
        Tecla("esc", "cancelar"))));
}

function Tecla(key: string, what: string): View {
  return Row({ gap: 1 }, Text(`[${key}]`, { color: theme().warning, bold: true }), Text(what));
}
