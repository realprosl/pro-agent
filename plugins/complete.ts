// Las órdenes que se ofrecen al poner "/" en la entrada. Servicio:
//
//   complete:commands   lo que se lleva escrito -> lo que se puede poner (ver «Escribir un plugin» en el README)
//
// Para cambiarlo por otro basta con cargar uno que también ofrezca complete:commands: manda el
// último, y al quitarlo vuelve este.
import { parseTranscript, record } from "../common";

@dlexport("plugin_info") function info(): string { return "complete\ncomplete:commands\ncomplete:commands: enseña las órdenes al escribir /"; }

// Las que empiezan por lo escrito.
function commands(typed: string, all: string[]): string {
  if (typed.startsWith("/") == false || typed.includes(" ")) return "";
  const fits: string[] = all.filter((one: string): boolean => one.startsWith(typed));
  // La que ya está entera va delante de las que siguen: /model antes que /models.
  const whole = (one: string): boolean => one.split("\n")[0] == typed;
  return [...fits.filter((one: string): boolean => whole(one)), ...fits.filter((one: string): boolean => whole(one) == false)]
    .map((one: string): string => {
      const parts: string[] = one.split("\n");
      return record("run", parts[0] + "\n" + parts[0] + " \n" + parts[1]);
    }).join("");
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service != "complete:commands") return err<string>("servicio desconocido: " + service);
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  const roles: string[] = parsed.value().roles;
  return ok(commands(parsed.value().contents[0], parsed.value().contents.filter((text: string, i: number): boolean => roles[i] == "command")));
}
