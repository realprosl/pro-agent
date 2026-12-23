// Los proveedores que se conocen y la lista de modelos que da cada uno (GET <url>/models, como la de OpenAI).
// Sin red ni ficheros: lo usa plugins/models.ts.
import JSON from "estatic:json";
import { jsonArrayGet, jsonArrayLength, jsonAsNumber, jsonAsString, jsonIsArray, jsonIsNumber, jsonIsObject, jsonIsString, jsonObjectGet } from "estatic:json";

/** `key` es la variable de entorno de su clave; "" si no lleva. */
export interface Provider { name: string; url: string; key: string; }
/** `context`: los tokens que admite, "" si no lo dice. */
export interface Offer { id: string; context: string; created: number; }

const openai: string = "https://api.openai.com/v1";
const known: Provider[] = [
  { name: "deepseek", url: "https://api.deepseek.com", key: "DEEPSEEK_API_KEY" },
  { name: "openai", url: openai, key: "OPENAI_API_KEY" },
  { name: "gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai", key: "GEMINI_API_KEY" },
  { name: "openrouter", url: "https://openrouter.ai/api/v1", key: "OPENROUTER_API_KEY" },
  { name: "groq", url: "https://api.groq.com/openai/v1", key: "GROQ_API_KEY" },
  { name: "mistral", url: "https://api.mistral.ai/v1", key: "MISTRAL_API_KEY" },
  { name: "xai", url: "https://api.x.ai/v1", key: "XAI_API_KEY" },
  { name: "together", url: "https://api.together.xyz/v1", key: "TOGETHER_API_KEY" },
  { name: "ollama", url: "http://localhost:11434/v1", key: "" },
  { name: "lmstudio", url: "http://localhost:1234/v1", key: "" }
];

/** La dirección sin lo que no la distingue: https://api.deepseek.com y https://api.deepseek.com/v1/ son la misma. */
export function sameUrl(a: string, b: string): boolean { return plain(a) == plain(b); }
function plain(url: string): string {
  let out: string = url;
  while (out.endsWith("/")) out = out.substring(0, out.length - 1);
  return out.endsWith("/v1") ? out.substring(0, out.length - 3) : out;
}

export function hostOf(url: string): string {
  const parts: string[] = url.split("/");
  return parts.length > 2 ? parts[2] : url;
}

/** Los de `own` (dirección y clave de lo que ya se usa) y, detrás, los conocidos que falten. `ready` dice si está puesta una clave. */
export function providers(own: Provider[], ready: (key: string) => boolean): Provider[] {
  // OPENAI_API_KEY puede ser la clave de otro servidor (OPENAI_BASE_URL): a OpenAI no se le manda.
  const taken: boolean = own.some((p: Provider): boolean => p.key == "OPENAI_API_KEY" && sameUrl(p.url, openai) == false);
  const out: Provider[] = [];
  for (const one of [...own, ...known.filter((p: Provider): boolean => taken == false || p.key != "OPENAI_API_KEY")]) {
    const at: number = out.findIndex((p: Provider): boolean => sameUrl(p.url, one.url));
    if (at >= 0) {
      if (ready(out[at].key) == false && ready(one.key)) out[at] = { name: out[at].name, url: one.url, key: one.key };
      continue;
    }
    const famous: number = known.findIndex((p: Provider): boolean => sameUrl(p.url, one.url));
    const name: string = famous >= 0 ? known[famous].name : hostOf(one.url);
    const again: number = out.filter((p: Provider): boolean => p.name == name || p.name.startsWith(name + "#")).length;
    out.push({ name: again == 0 ? name : name + "#" + numberToString(again + 1), url: one.url, key: one.key });
  }
  return out;
}

function textAt(value: constRef<JsonValue>, name: string): string {
  const found: JsonValue = jsonObjectGet(value, name);
  return jsonIsString(found) ? jsonAsString(found) : "";
}
function countAt(value: constRef<JsonValue>, name: string): number {
  const found: JsonValue = jsonObjectGet(value, name);
  return jsonIsNumber(found) ? Math.floor(jsonAsNumber(found)) : 0;
}

// Cada servidor lo llama de una forma.
const contextNames: string[] = ["context_length", "context_window", "max_context_length", "max_model_len"];
// Los que no son para conversar. No todas las listas lo dicen: se mira el nombre.
const others: string[] = ["embed", "whisper", "tts", "dall-e", "moderation", "transcribe", "realtime", "-audio", "-image", "sora", "rerank"];

// Se guarda en un fichero de una línea por modelo y se escribe en una orden: sin espacios ni nada raro.
function usable(id: string): boolean {
  if (id.length == 0 || id.length > 200 || id.startsWith("#")) return false;
  return id.split("").every((c: string): boolean => c > " " && c <= "~" && c != "=");
}

/** Lee la respuesta: {"data": […]} o la lista suelta. Los más nuevos primero, si el proveedor da la fecha. */
export function readOffers(body: string): Result<Offer[], string> {
  const parsed = JSON.parse<JsonValue>(body);
  if (parsed.isOk() == false) return err<Offer[]>("no ha dado una lista de modelos");
  const root: JsonValue = parsed.value();
  const list: JsonValue = jsonIsObject(root) ? jsonObjectGet(root, "data") : root;
  if (jsonIsArray(list) == false) return err<Offer[]>("no ha dado una lista de modelos");
  const out: Offer[] = [];
  for (let i = 0; i < jsonArrayLength(list); i++) {
    const one: JsonValue = jsonArrayGet(list, i);
    if (jsonIsObject(one) == false) continue;
    const full: string = textAt(one, "id");
    // Gemini los da como "models/gemini-…".
    const id: string = full.startsWith("models/") ? full.substring(7) : full;
    const lower: string = id.toLowerCase();
    if (usable(id) == false || others.some((word: string): boolean => lower.includes(word)) || out.some((o: Offer): boolean => o.id == id)) continue;
    const sizes: number[] = contextNames.map((name: string): number => countAt(one, name)).filter((n: number): boolean => n > 0);
    out.push({ id: id, context: sizes.length > 0 ? numberToString(sizes[0]) : "", created: countAt(one, "created") });
  }
  // El puesto desempata: sin fechas, se queda como la dio.
  const ranked: number[] = out.map((o: Offer, i: number): number => i);
  ranked.sort((a: number, b: number): number => out[a].created == out[b].created ? a - b : out[b].created - out[a].created);
  return ok(ranked.map((i: number): Offer => out[i]));
}

/** Los que llevan todas las palabras de `filter`. */
export function matching(offers: Offer[], filter: string): Offer[] {
  const words: string[] = filter.toLowerCase().split(" ").filter((word: string): boolean => word.length > 0);
  return offers.filter((o: Offer): boolean => words.every((word: string): boolean => o.id.toLowerCase().includes(word)));
}

/** "128000" -> "128k tokens". */
export function sizeOf(context: string, count: number): string {
  if (context.length == 0) return "";
  if (count >= 1000000) return numberToString(Math.round(count / 100000) / 10) + "M tokens";
  return count >= 1000 ? numberToString(Math.round(count / 1000)) + "k tokens" : context + " tokens";
}
