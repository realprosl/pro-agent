// Plugin "tool:time": fecha y hora locales. Escrito en Estatic.
import Date from "estatic:date";
import { definePlugin } from "estatic:plugin";
import { toString } from "estatic:number";

function two(n: number): string { return n < 10 ? "0" + toString(n) : toString(n); }

function call(service: string, payload: string): Result<string> {
  if (service != "tool:time") return err<string>("servicio desconocido: " + service);
  const d = new Date();
  return ok(toString(d.getFullYear()) + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + " " + two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()));
}

definePlugin("tool-time", "tool:time", "tool:time: devuelve la fecha y la hora actuales (sin argumento)", call);
