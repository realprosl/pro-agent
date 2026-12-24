// Entrar en una cuenta con el navegador, para probar la vuelta: /entrar <puerto>.
import { parseTranscript } from "pro-agent/common";

@dlexport("plugin_info") function info(): string { return "entrar\ncommand:entrar\ncommand:entrar: entra en una cuenta"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>("mal");
  const at: number = parsed.value().roles.indexOf("callback");
  if (at >= 0) return ok("done\nha llegado " + parsed.value().contents[at]);
  return ok("callback\n" + parsed.value().contents[0] + "\n/auth/vuelta\nhttps://cuentas.example/entrar?a=1&b=2\nSigue en el navegador.");
}
