// Otro complete:commands, para probar que se puede cambiar el de serie.
import { parseTranscript, record } from "pro-agent/common";

@dlexport("plugin_info") function info(): string { return "otra-lista\ncomplete:commands"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  return ok(parsed.value().contents[0] == "/" ? record("run", "la mía\n/tools\nde otro plugin") : "");
}
