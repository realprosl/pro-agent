// Lo que dibuja un plugin, puesto en su sitio. Son registros:
//
//   line     líneas del terminal ya pintadas, o HTML
//   item     "<cuál>\n<lo mismo>": se puede pulsar (y al plugin le llega press)
//   keys     las teclas que quiere mientras se ve, separadas por espacios
//
// y, en el navegador, donde lo que se pulsa o se escribe tiene que ser de la página:
//
//   button   "<cuál>\n<variante>\n<texto>"             row     registros, uno al lado de otro
//   box      "<clases>\n<título>\n<pie>\n<registros>"   field   el campo de lo escrito (su pista)
//   files    un botón para elegir ficheros             icon    "<cuál>\n<texto>", un botón sin fondo
import { View, Variant, useKey, FILL, Box, Button, Column, FilePicker, Lines, Pressable, Row, Text, TextInput, Empty } from "easy-ui/ui";
import { rawElement } from "easy-ui/lib/html/element";
import { fitWidth } from "easy-ui/lib/ansi";
import { parseInt } from "estatic:number";
import { Transcript, parseTranscript, record } from "../../common";
import { hasService, pluginViewOf, pluginsVersion } from "../registry";
import { tell, touched } from "../pieces";
import { draft } from "../ui";
import { clase, enWeb } from "../estilos";
import { cleanBuffer } from "../wrap";

const none: string[] = [];

export function readPieces(reply: string): Transcript {
  const parsed = parseTranscript(reply);
  return parsed.isOk() ? parsed.value() : new Transcript();
}

export function Html(text: string): View { return rawElement("div", "", "", none, text); }
// Sin caja propia: lo de dentro se coloca como si lo hubiera pintado el núcleo.
export function HtmlSuelto(text: string): View { return rawElement("ui-c", "", "", none, text); }
export function Pintado(text: string, width: number): View { return Lines(cleanBuffer(text).split("\n").map((one: string): string => fitWidth(one, width))); }

/** Una lista de registros line e item. */
export function Piezas(reply: Transcript, press: (at: number) => void, show: (text: string) => View): View[] {
  return reply.roles.map((role: string, i: number): View => {
    const content: string = reply.contents[i];
    if (role != "item") return show(content);
    const eol: number = content.indexOf("\n");
    const at: number = parseInt(content.substring(0, eol));
    return Pressable((): void => press(at), show(content.substring(eol + 1)));
  });
}

// Quien no tiene nada que atender antes que el plugin.
export function nothing(key: string): boolean { return false; }

/** La parte `service` de la pantalla, o nada si ningún plugin la tiene. `guard` ve antes las teclas y lo escrito. */
export function Pieza(service: string, width: number, data: string, guard: (key: string) => boolean): View {
  pluginsVersion.get();
  if (hasService(service) == false) return Empty();
  if (service == "view:input") touched.get();
  const payload: string = data + record("width", numberToString(width));
  const drawn: string = enWeb() ? pluginViewOf(service, "html", payload) : "";
  const html: boolean = drawn.length > 0;
  const reply: Transcript = readPieces(html ? drawn : pluginViewOf(service, "terminal", payload));
  for (const key of reply.contents.filter((text: string, i: number): boolean => reply.roles[i] == "keys").join(" ").split(" ")) {
    if (key.length > 0) useKeyFor(service, payload, key, guard);
  }
  const shown: View[] = reply.roles.map((role: string, i: number): View => role == "keys" ? Empty() : Trozo({ service: service, payload: payload, html: html, width: width }, role, reply.contents[i], guard)).filter((v: View, i: number): boolean => reply.roles[i] != "keys");
  return shown.length == 0 ? Empty() : shown.length == 1 ? shown[0] : Column({ width: FILL }, ...shown);
}

function useKeyFor(service: string, payload: string, key: string, guard: (key: string) => boolean): void {
  const press = (): void => { if (guard(key) == false) tell(service, payload + record("key", key)); };
  // alt+enter llega como alt más el carácter de retorno.
  if (key == "alt+enter") { useKey("alt+\r", press); useKey("alt+\n", press); }
  else useKey(key, press);
}

interface Sitio { service: string; payload: string; html: boolean; width: number; }

// Un recuadro lleva filas y cosas sueltas; una fila, cosas sueltas.
function Trozo(at: Sitio, role: string, content: string, guard: (key: string) => boolean): View {
  if (role != "box") return Fila(at, role, content, guard);
  const parts: string[] = content.split("\n");
  const inside: Transcript = readPieces(parts.slice(3).join("\n"));
  return Box({ width: FILL, title: parts[1], footer: parts[2], style: clase(parts[0]) },
    ...inside.roles.map((kind: string, i: number): View => Fila(at, kind, inside.contents[i], guard)));
}

function Fila(at: Sitio, role: string, content: string, guard: (key: string) => boolean): View {
  if (role != "row") return Suelto(at, role, content, guard);
  const inside: Transcript = readPieces(content);
  return Row({ gap: 1 }, ...inside.roles.map((kind: string, i: number): View => Suelto(at, kind, inside.contents[i], guard)));
}

function Suelto(at: Sitio, role: string, content: string, guard: (key: string) => boolean): View {
  const service: string = at.service;
  const payload: string = at.payload;
  const press = (which: string): void => { tell(service, payload + record("press", which)); };
  const parts: string[] = content.split("\n");
  const dibujo = (text: string): View => at.html ? HtmlSuelto(text) : Pintado(text, at.width);
  if (role == "item") return Pressable((): void => press(parts[0]), dibujo(parts.slice(1).join("\n")));
  if (role == "button") return Button({ variant: variantOf(parts[1]), onPress: () => { press(parts[0]); } }, Text(parts.slice(2).join(" ")));
  // Con la lista abierta, enter es para lo marcado.
  if (role == "icon") return Button({ ghost: true, style: clase("clip"), onPress: () => { press(parts[0]); } }, Text(parts.slice(1).join(" ")));
  if (role == "field") return TextInput({ bind: draft, onSubmit: (typed: string) => { if (guard("enter") == false) tell(service, payload + record("send", typed)); }, placeholder: content });
  if (role == "files") return FilePicker({}, Text(content, { style: clase("clip") }));
  return dibujo(content);
}

function variantOf(name: string): Variant {
  if (name == "success") return "success";
  if (name == "danger") return "danger";
  if (name == "warning") return "warning";
  return name == "primary" ? "primary" : "neutral";
}
