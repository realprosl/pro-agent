// Los atajos de la configuración para quitar y poner plugins: "key alt+g git". Con varios nombres, todos a la
// vez; "reset" vuelve a poner los que se quiten con algún atajo.
import { toggle } from "./actions";
import { Shortcut, keyLines, keyWhere, pluginCatalog, servicesOf, setShortcuts, shortcuts } from "./registry";

const resetName: string = "reset";

// Las del núcleo, las de escribir y las que un terminal no distingue de otras (ctrl+i es el tabulador, ctrl+m es enter…).
const taken: string[] = ["a", "b", "c", "e", "h", "i", "j", "k", "m", "o", "u", "v", "w", "x"].map((letter: string): string => "ctrl+" + letter);
const letters: string = "abcdefghijklmnopqrstuvwxyz";

function known(key: string): boolean {
  if (["f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12"].includes(key)) return true;
  const alt: boolean = key.startsWith("alt+");
  const last: string = key.substring(alt ? 4 : 5);
  return last.length == 1 && (alt ? (letters + "0123456789").includes(last) : key.startsWith("ctrl+") && letters.includes(last));
}

function problemWith(words: string[], before: Shortcut[]): string {
  if (words.length < 3) return "se escribe «key alt+g git»";
  const key: string = words[1];
  if (known(key) == false) return `no se entiende la tecla «${key}»: alt+letra, ctrl+letra o f1 a f12`;
  if (taken.includes(key) || servicesOf("key:").includes(key)) return `«${key}» ya se usa para otra cosa`;
  if (before.some((s: Shortcut): boolean => s.key == key)) return `«${key}» está dos veces`;
  const names: string[] = pluginCatalog().map((row: string): string => row.split("\t")[1]);
  const strange: string[] = words.slice(2).filter((name: string): boolean => name != resetName && names.includes(name) == false);
  return strange.length > 0 ? `no hay ningún plugin que se llame «${strange[0]}»` : "";
}

/** Lee los atajos. Devuelve lo que esté mal; los demás valen. */
export function loadShortcuts(): string[] {
  const good: Shortcut[] = [];
  const wrong: string[] = [];
  for (let i = 0; i < keyLines().length; i++) {
    const words: string[] = keyLines()[i].split(" ").filter((word: string): boolean => word.length > 0);
    const why: string = problemWith(words, good);
    if (why.length > 0) wrong.push(`${keyWhere()[i]}: ${why}`); else good.push({ key: words[1], names: words.slice(2) });
  }
  setShortcuts(good);
  return wrong;
}

/** Se ha pulsado: si alguno de los suyos está puesto, los quita; si no, los pone. */
export function pressShortcut(key: string): void {
  const names: string[] = shortcuts().filter((s: Shortcut): boolean => s.key == key).map((s: Shortcut): string => s.names.join(" ")).join(" ").split(" ");
  const back: boolean = names.includes(resetName);
  const mine: string[] = back ? shortcuts().map((s: Shortcut): string => s.names.join(" ")).join(" ").split(" ") : names;
  const rows: string[] = pluginCatalog();
  const on: string[] = mine.filter((name: string): boolean => rows.some((row: string): boolean => row.startsWith("on\t" + name + "\t")));
  const off: string[] = mine.filter((name: string, i: number): boolean => mine.indexOf(name) == i && rows.some((row: string): boolean => row.startsWith("off\t" + name + "\t")));
  if (back || on.length == 0) toggle(off, true); else toggle(on, false);
}
