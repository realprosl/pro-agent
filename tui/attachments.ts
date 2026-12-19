// Lo que acompaña a un mensaje. Qué es una imagen o un archivo, y de dónde sale, lo
// decide un plugin con los servicios "input:…" (ver plugins/attach.ts):
//   input:paste      lo pegado            input:clipboard  "" (ctrl+v)
//   input:message    el texto al enviarlo
// Responde registros: image ("nombre\nmime\nruta"), file ("nombre\ntexto"), text (para
// la entrada) y error. "" = no es cosa suya.
import { signal } from "easy-tui/tui";
import { parseTranscript } from "../common";
import { callService, hasService } from "./registry";
import { addEntry } from "./state";
import { insertText } from "./ui";

export interface Attachment { kind: string; name: string; content: string; }
export interface Message { text: string; files: Attachment[]; }

const none: Attachment[] = [];
/** Lo adjunto al mensaje que se está escribiendo. */
export const attached = signal<Attachment[]>(none);

export function attachmentName(content: string): string { return content.split("\n")[0]; }

// Guarda lo que haya en los registros. Devuelve false si no había nada.
export function takeRecords(records: string): boolean {
  const parsed = parseTranscript(records);
  if (parsed.isOk() == false || parsed.value().roles.length == 0) return false;
  const contents: string[] = parsed.value().contents;
  const kinds: string[] = parsed.value().roles;
  for (let i = 0; i < kinds.length; i++) {
    if (kinds[i] == "text") insertText(contents[i]);
    else if (kinds[i] == "error") addEntry("error", contents[i]);
    else attached.set([...attached.peek(), { kind: kinds[i], name: attachmentName(contents[i]), content: contents[i] }]);
  }
  return true;
}

export function askInput(service: string, payload: string): boolean {
  if (hasService(service) == false) return false;
  const reply = callService(service, payload);
  if (reply.isOk() == false) { addEntry("error", reply.error()); return true; }
  return takeRecords(reply.value());
}

export function dropLastAttachment(): void { attached.set(attached.peek().slice(0, -1)); }

// Todo lo adjunto al mensaje, con lo que el plugin encuentre en su texto.
export function takeAttachments(text: string): Attachment[] {
  askInput("input:message", text);
  const files: Attachment[] = attached.peek();
  attached.set(none);
  return files;
}
