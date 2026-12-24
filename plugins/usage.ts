// Lo gastado y cómo va la suscripción, en el pie. El núcleo pasa spent ("contexto entrada salida"),
// un registro quota por ventana ("nombre\npercent\nreset") y minute; lo de left va a la izquierda y
// lo de right, a la derecha.
import { View, theme, Row, Text, Meter, Empty, Variant, variantColor } from "easy-ui/tui";
import { parseInt } from "estatic:number";
import { parseTranscript, record } from "../common";
import { Payload, draw } from "../piece";

interface Spent { context: number; input: number; output: number; }
interface Quota { name: string; percent: number; reset: number; }

@dlexport("plugin_info") function info(): string { return "usage\nview:footer\nview:footer: tokens gastados y suscripción"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> { return err<string>("servicio desconocido: " + service); }

// 950, 12,3k, 1,2M
function short(n: number): string {
  if (n < 1000) return `${n}`;
  const thousands: boolean = n < 999950;
  return `${Math.round(n / (thousands ? 100 : 100000)) / 10}`.replace(".", ",") + (thousands ? "k" : "M");
}

// ↑11,1k ↓2,2k · ctx 3,7k
function Tokens(s: Spent): View {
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
function Suscripcion(list: Quota[], now: number, width: number): View {
  // En una terminal estrecha, sin barras.
  return list.length == 0 ? Empty() : Row({ gap: 2 }, ...list.map((q: Quota): View => Ventana(q, now, width >= 70)));
}

// Lo dibujado, con el nombre del lado al que va.
function side(name: string, drawn: string): string {
  const parsed = parseTranscript(drawn);
  return parsed.isOk() ? parsed.value().contents.map((one: string): string => record(name, one)).join("") : "";
}

@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  if (service != "view:footer") return ok("");
  const data: Payload = new Payload(payload);
  const n: number[] = data.text("spent").split(" ").map((part: string): number => parseInt(part));
  const spent: Spent = { context: n[0], input: n[1], output: n[2] };
  const quotas: Quota[] = data.all("quota").map((one: string): Quota => {
    const parts: string[] = one.split("\n");
    return { name: parts[0], percent: parseInt(parts[1]), reset: parseInt(parts[2]) };
  });
  const minute: number = data.count("minute");
  const width: number = data.count("width");
  return ok(side("left", draw(surface, () => Tokens(spent))) + side("right", draw(surface, () => Suscripcion(quotas, minute, width))));
}
