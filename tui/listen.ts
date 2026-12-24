// Dictar desde otro equipo: graba la pantalla desde la que se pide, con su micrófono, y aquí llega el sonido
// (easy-ui, `listen`). Lo que se hace con él es cosa del plugin que ofrezca input:audio (voice). Le llegan registros:
//
//   press    se ha pulsado el botón del micrófono        remote   esa pantalla puede grabar
//   event    "<tipo>\n<texto>\n<fichero>", lo que va contando la grabación
import { AudioEvent, listen } from "easy-ui/ui";
import { Root, activeRoot, enterRoot } from "easy-ui/lib/core/component";
import { record } from "../common";
import { ask } from "./actions";
import { hasService } from "./registry";

const service: string = "input:audio";
const nobody: rc<Root>[] = [];
let recording: rc<Root>[] = nobody;

export function canDictate(): boolean { return hasService(service); }

/** Lo que se le dice a un plugin de la pantalla que le habla. */
export function screenFacts(): string { return listen("") ? record("remote", "1") : ""; }

export function pressDictate(): void { ask(service, record("press", "1") + screenFacts()); }

export function heard(event: AudioEvent): void {
  if (event.kind == "done" || event.kind == "error") recording = nobody;
  ask(service, record("event", event.kind + "\n" + event.text.replaceAll("\n", " ") + "\n" + event.path));
}

/** start, stop o cancel. Las dos últimas, a la que esté grabando, aunque lo pida otra. */
export function listenThere(action: string): void {
  if (action == "start") { if (listen("start")) recording = [activeRoot()]; return; }
  if (recording.length == 0) return;
  const before: rc<Root> = enterRoot(recording[0]);
  listen(action);
  enterRoot(before);
  if (action == "cancel") recording = nobody;
}

/** Si se va quien estaba dictando, se deja. Lo llama main.ts cada poco. */
export function checkListening(): void {
  if (recording.length > 0 && recording[0].top.length == 0) heard({ kind: "error", text: "se ha cerrado la pantalla que grababa", path: "" });
}
