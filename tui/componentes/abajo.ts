// Lo que va en el sitio de la entrada: la pregunta de permiso (cada una, un componente nuevo), una lista
// para elegir o la entrada.
import { View, component, useScreenSize } from "easy-ui/ui";
import { phase, question } from "../agent";
import { options } from "../choice";
import { askData, choiceData, count } from "../pieces";
import { useMainWidth } from "../subagents";
import { Entrada } from "./entrada";
import { Pieza, nothing } from "./pieza";

export function Abajo(): View {
  const [columns, height] = useScreenSize();
  const width: number = useMainWidth();
  if (phase.get() == "confirm") return component(`permiso${question.get()}`, () => Pieza("view:ask", width, askData() + count("height", height), nothing));
  if (options.get().length > 0) return component("eleccion", () => Pieza("view:choice", width, choiceData() + count("height", height), nothing));
  return component("entrada", Entrada);
}
