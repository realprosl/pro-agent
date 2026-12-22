// Solo la vista de complete:list, para probar que se cambia aparte de lo que se ofrece.
import { parseTranscript, record, option } from "pro-agent/common";
import { escapeHtml } from "pro-agent/views";

@dlexport("plugin_info") function info(): string { return "otra-vista\ncomplete:list"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> { return ok(""); }
@dlexport("plugin_view") function view(surface: string, service: string, payload: string): Result<string> {
  const parsed = parseTranscript(payload.substring(payload.indexOf("\n\n") + 2));
  if (parsed.isOk() == false) return ok("");
  const web: boolean = surface == "html";
  return ok(parsed.value().contents.map((one: string, i: number): string => {
    const text: string = (numberToString(i) == option(payload, "marked", "") ? "=> " : "-- ") + one.split("\n")[0];
    return record("item", numberToString(i) + "\n" + (web ? "<i>" + escapeHtml(text) + "</i>" : text));
  }).join("") + record("line", web ? "<hr>" : "fin de la lista\x1b[2J"));
}
