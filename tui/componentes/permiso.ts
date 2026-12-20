// La pregunta antes de escribir o ejecutar.
import { View, Variant, theme, useKey, useScreenSize, FILL, Box, Button, Column, Row, Text, Empty } from "easy-ui/ui";
import { Llamada } from "./vista";
import { IconoEstado } from "./icono";
import { Recortado } from "./dibujo";
import { answerConfirmation, cancelConfirmation, pendingCall, askReason, offer, question } from "../agent";
import { expanded } from "../ui";
import { plain } from "../wrap";
import { clase, enWeb } from "../estilos";

export function Permiso(): View {
  // Cada respuesta dice a qué pregunta contesta: con el terminal y la web abiertos, la de una
  // que ya no está no puede valer para la siguiente.
  const id: number = question.get();
  const answer = (choice: string) => { answerConfirmation(choice, id); };
  // Los atajos solo existen mientras se ve la pregunta.
  useKey("y", () => { answer("y"); });
  useKey("s", () => { answer("y"); });
  useKey("a", () => { answer("a"); });
  useKey("p", () => { answer("p"); });
  useKey("n", () => { answer("n"); });
  const t = theme();
  const [columns, height] = useScreenSize();
  const call = pendingCall.get();
  const reason: string = askReason.get();
  const rules: string[] = offer.get().split("\n").filter((r: string): boolean => r.length > 0);
  const rows: number = expanded.get() ? Math.max(3, height - 10) : 6;
  return Box({ width: FILL, borderColor: t.warning, style: clase("permiso") },
    Row({ gap: 0 },
      IconoEstado(),
      Column({ width: FILL },
        Text(`¿Permitir ${call.tool}?`, { color: t.warning, bold: true }),
        Recortado({ max: rows, before: "  … ", after: "líneas más (ctrl+o para verlas)", warn: true },
          Row({ gap: 0 }, Text("  "), Llamada(call.tool, call.args))),
        reason.length > 0 ? Text(`Ojo: ${plain(reason)}`, { color: t.danger, wrap: true }) : Empty(),
        Row({ gap: 2 },
          Respuesta("y", "sí", "success", () => { answer("y"); }),
          Respuesta("n", "no", "danger", () => { answer("n"); }),
          Respuesta("esc", "cancelar", "neutral", () => { cancelConfirmation(id); })),
        rules.length > 0 ? Siempre(rules, answer) : Empty())));
}

// Qué se permitiría con "siempre".
function Siempre(rules: string[], answer: (choice: string) => void): View {
  return Column({ width: FILL },
    Row({ gap: 2 },
      Text("siempre:"),
      Respuesta("a", "en esta sesión", "neutral", () => { answer("a"); }),
      Respuesta("p", "en este proyecto", "neutral", () => { answer("p"); })),
    Text(`→ ${plain(rules.join(" y "))}`, { color: theme().muted, wrap: true }));
}

// En el terminal, la tecla; en la web, un botón (y la tecla también vale).
function Respuesta(key: string, what: string, variant: Variant, press: () => void): View {
  if (enWeb()) return Button({ variant: variant, onPress: press }, Text(what));
  return Row({ gap: 1 }, Text(`[${key}]`, { color: theme().warning, bold: true }), Text(what));
}
