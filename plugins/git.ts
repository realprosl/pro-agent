// Panel con la rama de Git y los ficheros cambiados de la carpeta de trabajo. Un proceso
// aparte mira cada pocos segundos (option git_every, 3) y solo avisa si algo ha cambiado.
// Fuera de un repositorio no se ve.
import { View, Color, signal, theme, Column, Row, Text, Empty } from "easy-tui/tui";
import { truncate } from "easy-tui/lib/ansi";
import { parseInt } from "estatic:number";
import { option, record } from "../common";
import { paintPanel, panelWidth, panelHeight } from "../panel";

interface Change { mark: string; path: string; }

const noChanges: Change[] = [];
const branch = signal<string>("");
/** "↑2 ↓1", o "" si está al día o no sigue a ninguna. */
const distance = signal<string>("");
const changes = signal<Change[]>(noChanges);
let every: number = 3;

@dlexport("plugin_info") function info(): string { return "git\npanel:right:git,boot:git,event:git\npanel:right:git: rama y ficheros cambiados"; }

@dlexport("plugin_configure") function configure(options: string): Result<string> {
  every = Math.max(1, parseInt(option(options, "git_every", "3")));
  return ok("");
}

// Cada estado va en una sola línea, con tabuladores en vez de saltos.
function watcher(): string {
  return "export GIT_OPTIONAL_LOCKS=0; last=-; while :; do now=$(git -c core.quotePath=false -c core.fsmonitor=false status --porcelain=v2 --branch 2>/dev/null | tr '\\n' '\\t'); [ \"$now\" = \"$last\" ] || printf '%s\\n' \"$now\"; last=$now; sleep " + numberToString(every) + "; done";
}

// "1 .M N... 100644 100644 100644 <hash> <hash> ruta" (ver git status --porcelain=v2)
function readChange(text: string): Change {
  const parts: string[] = text.split(" ");
  if (parts[0] == "?") return { mark: "?", path: parts.slice(1).join(" ") };
  if (parts[0] == "u") return { mark: "!", path: parts.slice(10).join(" ") };
  const letters: string = parts[1].replaceAll(".", "");
  return { mark: letters.substring(0, 1), path: parts.slice(parts[0] == "2" ? 9 : 8).join(" ") };
}

function read(status: string): void {
  const rows: string[] = status.split("\t").filter((row: string): boolean => row.length > 0);
  const after = (start: string): string => {
    for (const row of rows) { if (row.startsWith(start)) return row.substring(start.length); }
    return "";
  };
  const head: string = after("# branch.head ");
  const ab: string[] = after("# branch.ab ").split(" ");
  const ahead: string = ab.length == 2 && ab[0] != "+0" ? "↑" + ab[0].substring(1) : "";
  const behind: string = ab.length == 2 && ab[1] != "-0" ? "↓" + ab[1].substring(1) : "";
  branch.set(head == "(detached)" ? after("# branch.oid ").substring(0, 8) : head);
  distance.set((ahead + " " + behind).trim());
  // En un renombrado, la ruta de antes va detrás y empieza como cualquier otra: solo valen
  // las líneas con su tipo.
  changes.set(rows.filter((row: string): boolean => row.startsWith("1 ") || row.startsWith("2 ") || row.startsWith("u ") || row.startsWith("? ")).map(readChange));
}

function Git(): View {
  const t = theme();
  const all: Change[] = changes.get();
  if (branch.get().length == 0) return Empty();
  const room: number = Math.max(0, panelHeight.get() - 1);
  // Si no caben todos, la última línea dice cuántos faltan.
  const shown: Change[] = all.length <= room ? all : all.slice(0, Math.max(0, room - 1));
  const width: number = panelWidth.get();
  return Column({ width: width },
    Row({},
      Text(truncate(branch.get(), width - 8), { color: t.accent, bold: true }),
      Text(distance.get(), { color: t.warning })),
    all.length == 0 ? Text("sin cambios", { color: t.muted }) : Empty(),
    ...shown.map((c: Change): View => Fichero(c, width)),
    shown.length < all.length ? Text(`… ${all.length - shown.length} más`, { color: t.muted }) : Empty());
}

function Fichero(change: Change, width: number): View {
  const t = theme();
  const color: Color = change.mark == "A" || change.mark == "?" ? t.success : change.mark == "D" || change.mark == "!" ? t.danger : t.warning;
  const name: string = change.path.split("/")[change.path.split("/").length - 1];
  return Row({},
    Text(change.mark, { color: color, bold: true }),
    // Si no cabe la ruta entera, lo que importa es el nombre.
    Text(change.path.length <= width - 2 ? change.path : truncate("…/" + name, width - 2)));
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "panel:right:git") return ok(paintPanel("git", Git, payload));
  if (service == "boot:git") return ok(record("run", "git\n" + watcher()));
  if (service == "event:git") {
    if (payload.startsWith("line\n") == false) return ok("");
    read(payload.substring(5));
    return ok(record("refresh", "git"));
  }
  return err<string>("servicio desconocido: " + service);
}
