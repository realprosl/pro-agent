// Dos componentes del pie: lo gastado y la suscripción. Cada uno sigue solo sus señales.
import { View, theme, Row, Text, Meter, Empty, Variant, variantColor } from "easy-tui/tui";
import { useMainWidth } from "../subagents";
import { Spent, Quota, spent, quotas, minute } from "../usage";

// 950, 12,3k, 1,2M
function short(n: number): string {
  if (n < 1000) return `${n}`;
  const thousands: boolean = n < 999950;
  return `${Math.round(n / (thousands ? 100 : 100000)) / 10}`.replace(".", ",") + (thousands ? "k" : "M");
}

// ↑11,1k ↓2,2k · ctx 3,7k
export function Tokens(): View {
  const s: Spent = spent.get();
  const t = theme();
  return Row({ gap: 1 },
    Text(`↑${short(s.input)} ↓${short(s.output)}`, { color: t.accent }),
    s.context > 0 ? Text(`· ctx ${short(s.context)}`, { color: t.muted }) : Empty());
}

// Cuánto falta: "3d4h", "2h10m", "8m".
function until(reset: number, now: number): string {
  const left: number = Math.ceil(reset / 60) - now;
  if (left >= 1440) return `${Math.floor(left / 1440)}d${Math.floor(left / 60) % 24}h`;
  return left >= 60 ? `${Math.floor(left / 60)}h${left % 60}m` : `${left}m`;
}

function Ventana(q: Quota, now: number, bar: boolean): View {
  const t = theme();
  const renewed: boolean = q.reset > 0 && q.reset <= now * 60;
  const used: number = renewed ? 0 : q.percent;
  const variant: Variant = used >= 90 ? "danger" : used >= 75 ? "warning" : "success";
  return Row({ gap: 1 },
    Text(q.name, { color: t.muted }),
    bar ? Meter({ value: used / 100, segments: 4, variant: variant }) : Empty(),
    Text(`${used}%`, { color: variantColor(variant) }),
    q.reset > 0 && renewed == false ? Text(until(q.reset, now), { color: t.muted }) : Empty());
}

// 5h ▰▰▱▱ 42% 2h10m  7d ▰▰▰▱ 81% 3d4h. No ocupa nada si el proveedor no informa.
export function Suscripcion(): View {
  const list: Quota[] = quotas.get();
  if (list.length == 0) return Empty();
  const now: number = minute.get();
  const width: number = useMainWidth();
  // En una terminal estrecha, sin barras.
  return Row({ gap: 2 }, ...list.map((q: Quota): View => Ventana(q, now, width >= 70)));
}
