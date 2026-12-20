// La pregunta antes de escribir o ejecutar.
import { View, theme, useKey, useTerminalSize, Box, Column, Row, Text, Empty } from "easy-tui/tui";
import { useMainWidth } from "../subagents";
import { Llamada } from "./vista";
import { IconoEstado } from "./icono";
import { Recortado } from "./dibujo";
import { answerConfirmation, pendingCall, askReason, offer } from "../agent";
import { expanded } from "../ui";
import { wrapLines } from "../wrap";

export function Permiso(): View {
  // Los atajos solo existen mientras se ve la pregunta.
  useKey("y", () => { answerConfirmation("y"); });
  useKey("s", () => { answerConfirmation("y"); });
  useKey("a", () => { answerConfirmation("a"); });
  useKey("p", () => { answerConfirmation("p"); });
  useKey("n", () => { answerConfirmation("n"); });
  const t = theme();
  const [columns, height] = useTerminalSize();
  const width: number = useMainWidth();
  const call = pendingCall.get();
  const inner: number = width - 6;
  const reason: string = askReason.get();
  const rules: string[] = offer.get().split("\n").filter((r: string): boolean => r.length > 0);
  const rows: number = expanded.get() ? Math.max(3, height - 10) : 6;
  return Box({ width: width, borderColor: t.warning },
    Row({ gap: 0 },
      IconoEstado(),
      Column({ width: inner },
        Text(`¿Permitir ${call.tool}?`, { color: t.warning, bold: true }),
        Recortado({ width: inner, max: rows, before: "  … ", after: "líneas más (ctrl+o para verlas)", warn: true },
          Row({ gap: 0 }, Text("  "), Llamada(call.tool, call.args, inner - 2))),
        reason.length > 0 ? Text(wrapLines(`Ojo: ${reason}`, inner).join("\n"), { color: t.danger }) : Empty(),
        Row({ gap: 2 },
          Tecla("y", "sí"),
          Tecla("n", "no"),
          Tecla("esc", "cancelar")),
        rules.length > 0 ? Siempre(rules, inner) : Empty())));
}

// Qué se permitiría con "siempre".
function Siempre(rules: string[], width: number): View {
  return Column({},
    Row({ gap: 2 }, Text("siempre:"), Tecla("a", "en esta sesión"), Tecla("p", "en este proyecto")),
    Text(wrapLines(`→ ${rules.join(" y ")}`, width).join("\n"), { color: theme().muted }));
}

function Tecla(key: string, what: string): View {
  return Row({ gap: 1 }, Text(`[${key}]`, { color: theme().warning, bold: true }), Text(what));
}
