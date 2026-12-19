// Espera el botón de los cascos. BlueZ lo entrega como un teclado aparte que solo tiene
// los botones de los cascos, así que leerlo no da acceso a lo que se teclea.
import { Settings, voiceFolder, findButton } from "./setup";
import { shellQuote } from "../common";

// play, pausa, play/pausa y sus variantes de CD (ver avctp.c de BlueZ).
const keys: string = "119|164|200|201|207";

// Con evtest el botón es solo de pro-agent mientras está abierto; sin él, la música
// también responde. Uno solo a la vez: flock. Escribe "press" por cada pulsación.
// Lo filtra el propio shell porque awk (mawk) no suelta nada hasta llenar su búfer.
export function buttonScript(device: string): string {
  const path: string = shellQuote(device);
  const lock: string = "flock -n " + shellQuote(voiceFolder() + "/boton.lock");
  const told: string = "case $code in " + keys + ") echo press;; esac";
  return "if command -v evtest >/dev/null 2>&1; then " + lock + " stdbuf -oL evtest --grab " + path + " 2>/dev/null | while read -r text; do case $text in *'type 1 (EV_KEY), code '*'value 1') code=${text#*code }; code=${code%% *}; " + told + ";; esac; done\n"
    + "else " + lock + " stdbuf -i0 -oL od -An -v -w24 -t u2 <" + path + " 2>/dev/null | while read -r a b c d e f g h type code value rest; do [ \"$type $value\" = '1 1' ] && " + told + "; done; fi";
}
