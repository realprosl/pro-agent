// Plugin "tool:time": fecha y hora locales. Escrito en Estatic.
import Date from "estatic:date";
import { toString } from "estatic:number";

@dlexport("plugin_info") function info(): string { return "tool-time\ntool:time\ntool:time: devuelve la fecha y la hora actuales (sin argumento)"; }

function two(n: number): string { return n < 10 ? "0" + toString(n) : toString(n); }

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service != "tool:time") return err<string>("servicio desconocido: " + service);
  const d = new Date();
  return ok(toString(d.getFullYear()) + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + " " + two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()));
}

