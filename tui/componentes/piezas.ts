// Lo que pinta un plugin a trozos: registros item ("<cuál>\n<contenido>"), que se pueden pulsar, y
// line. El contenido son líneas del terminal o HTML.
import { View, Lines, Pressable } from "easy-ui/ui";
import { rawElement } from "easy-ui/lib/html/element";
import { fitWidth } from "easy-ui/lib/ansi";
import { parseInt } from "estatic:number";
import { Transcript, parseTranscript } from "../../common";
import { cleanBuffer } from "../wrap";

const none: string[] = [];

export function readPieces(reply: string): Transcript {
  const parsed = parseTranscript(reply);
  return parsed.isOk() ? parsed.value() : new Transcript();
}

export function Html(text: string): View { return rawElement("div", "", "", none, text); }
export function Pintado(text: string, width: number): View { return Lines(cleanBuffer(text).split("\n").map((one: string): string => fitWidth(one, width))); }

export function Piezas(reply: Transcript, press: (at: number) => void, show: (text: string) => View): View[] {
  return reply.roles.map((role: string, i: number): View => {
    const content: string = reply.contents[i];
    if (role != "item") return show(content);
    const eol: number = content.indexOf("\n");
    const at: number = parseInt(content.substring(0, eol));
    return Pressable((): void => press(at), show(content.substring(eol + 1)));
  });
}
