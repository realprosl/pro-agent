// Los sitios de la línea de estado (view:status) y del pie (view:footer), con los botones de los plugins.
import { View, component, Button, Row, Spread, Text, Empty, useAnimation } from "easy-ui/ui";
import { Transcript } from "../../common";
import { phase, queue, retryNote, summarizing } from "../agent";
import { scroll } from "../ui";
import { step, elapsed } from "../task";
import { useMainWidth } from "../subagents";
import { PluginButton, buttons } from "../buttons";
import { ask } from "../actions";
import { options } from "../choice";
import { enWeb } from "../estilos";
import { pluginViewOf, pluginsVersion } from "../registry";
import { Quota, minute, quotas, spent } from "../usage";
import { count, doing, fact, flag } from "../pieces";
import { HtmlSuelto, Pieza, Pintado, nothing, readPieces } from "./pieza";
import { visibleWidth } from "easy-ui/lib/ansi";

export function Estado(): View {
  const busy: boolean = phase.get() != "idle" && phase.get() != "confirm";
  // En el terminal, lo que se mueve lo mueve la hora.
  const now: number = busy && enWeb() == false ? useAnimation() : 0;
  const task = step.get();
  return Pieza("view:status", useMainWidth(), doing() + count("now", now) + count("queue", queue.get().length) + fact("retry", retryNote.get())
    + flag("summarizing", summarizing.get()) + flag("scrolled", scroll.get() > 0)
    + fact("step", task.text) + (task.percent >= 0 ? count("percent", task.percent) : "") + count("elapsed", elapsed.get()), nothing);
}

export function Pie(): View { return Spread({}, component("izquierda", () => Lado("left")), Row({ gap: 2 }, component("derecha", () => Lado("right")), component("botones", Botones))); }

// Lo que pone el plugin a un lado del pie.
export function Lado(side: string): View {
  pluginsVersion.get();
  const s = spent.get();
  const payload: string = count("width", useMainWidth()) + fact("spent", `${s.context} ${s.input} ${s.output}`) + count("minute", minute.get())
    + quotas.get().map((q: Quota): string => fact("quota", `${q.name}\n${q.percent}\n${q.reset}`)).join("");
  const html: string = enWeb() ? pluginViewOf("view:footer", "html", payload) : "";
  const reply: Transcript = readPieces(html.length > 0 ? html : pluginViewOf("view:footer", "terminal", payload));
  const texts: string[] = reply.contents.filter((text: string, i: number): boolean => reply.roles[i] == side);
  return texts.length == 0 ? Empty() : Row({ gap: 2 }, ...texts.map((text: string): View => html.length > 0 ? HtmlSuelto(text) : Pintado(text, visibleWidth(text.split("\n")[0]))));
}

// Los de los plugins. Se llega con el tabulador. Mientras hay que contestar a algo no están: el
// foco es de la pregunta.
export function Botones(): View {
  if (phase.get() == "confirm" || options.get().length > 0) return Empty();
  return Row({ gap: 1 }, ...buttons.get().map((b: PluginButton): View => Button({ ghost: true, onPress: () => { ask(b.service, "press"); } }, Text(b.label))));
}
