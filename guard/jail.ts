// La jaula de bubblewrap: con qué se llama a bwrap. Aquí solo se decide; quién y cuándo, en plugins/sandbox.ts.
//
// Dentro se ve el sistema en modo lectura, la carpeta personal vacía salvo las herramientas (y lo que se añada) y el
// proyecto. Solo se puede escribir en el proyecto, en /tmp (uno propio) y en lo que se añada.
import { shellQuote } from "../common";

export interface Jail {
  root: string;             // el proyecto
  cwd: string;
  home: string;
  tmp: string;              // lo que dentro es /tmp
  path: string;             // el PATH
  readable: string[];       // además
  writable: string[];
  pinned: string[];         // dentro del proyecto, se escribe pero no se mueve
  frozen: string[];         // dentro del proyecto, solo lectura: lo que se ejecuta después sin que nadie lo mire
  network: boolean;
}

// De la carpeta personal, lo que hace falta para compilar y probar. Nada con claves.
const tools: string[] = [".nvm", ".cargo/bin", ".cargo/registry", ".cargo/git", ".cargo/env", ".rustup", ".bun", ".deno", ".pyenv", ".rbenv", ".sdkman", ".volta", ".asdf", "go", ".local/bin", ".local/lib", ".local/share/estatic", ".local/share/uv", ".local/share/pnpm", ".local/share/mise", ".gitconfig", ".config/git/config", ".config/git/ignore", ".pro-agent/outputs", ".pro-agent/skills"];
// Lo que se tapa si el proyecto es la propia carpeta personal, o la contiene.
const secret: string[] = [".ssh", ".gnupg", ".aws", ".azure", ".kube", ".docker", ".config", ".mozilla", ".password-store", ".local/share/keyrings", ".pro-agent"];

export function inside(path: string, folder: string): boolean { return path == folder || folder == "/" || path.startsWith(folder + "/"); }

/** "~/x" con la carpeta personal, sin la barra final. */
export function expand(path: string, home: string): string {
  const full: string = path == "~" ? home : path.startsWith("~/") ? home + path.substring(1) : path;
  return full.length > 1 && full.endsWith("/") ? full.substring(0, full.length - 1) : full;
}

// Una carpeta del PATH de la carpeta personal: con lo que la rodea, que es donde están sus librerías.
function around(folder: string, home: string): string {
  if (folder.endsWith("/bin") == false) return folder;
  const parent: string = folder.substring(0, folder.length - 4);
  // Ni la carpeta personal ni las que mezclan de todo.
  return parent == home || parent == home + "/.local" || parent == home + "/.cargo" ? folder : parent;
}

function same(kind: string, paths: string[]): string[] { return paths.flatMap((path: string): string[] => [kind, path, path]); }
function empty(paths: string[]): string[] { return paths.flatMap((path: string): string[] => ["--tmpfs", path]); }

/** Los argumentos de bwrap, sin la orden. `exists` dice si hay algo en una ruta. Lo de después tapa a lo de antes. */
export function jailArgs(jail: constRef<Jail>, exists: (path: string) => boolean): string[] {
  const home: string = jail.home;
  const root: string = jail.root;
  // /run lleva los zócalos de Docker, D-Bus y el agente de ssh: con ellos se saldría de la jaula.
  const away: string[] = ["/home", "/root", "/run", "/mnt", "/media", "/var/tmp"].filter(exists);
  if (inside(home, "/home") == false && home != "/root") away.push(home);
  const names: string[] = ["/run/systemd/resolve", "/run/resolvconf", "/run/NetworkManager/resolv.conf"].filter(exists);
  const fromPath: string[] = jail.path.split(":").map((folder: string): string => expand(folder, home))
    .filter((folder: string): boolean => folder != home && ["/home", "/tmp", home].some((hiding: string): boolean => inside(folder, hiding))).map((folder: string): string => around(folder, home));
  const seen: string[] = [];
  for (const path of [...tools.map((name: string): string => home + "/" + name), ...fromPath, ...jail.readable]) {
    // Sobra lo que está dentro de algo ya puesto; y nada que contenga la carpeta personal entera.
    if (path.length == 0 || inside(home, path) || exists(path) == false || seen.some((before: string): boolean => inside(path, before))) continue;
    seen.push(path);
  }
  const masked: string[] = [root, ...jail.writable].some((path: string): boolean => inside(home, path)) ? secret.map((name: string): string => home + "/" + name).filter(exists) : [];
  return [
    "--die-with-parent", "--new-session", "--unshare-pid", "--unshare-ipc", "--unshare-uts", ...(jail.network ? [] : ["--unshare-net"]),
    ...same("--ro-bind", ["/"]), "--dev", "/dev", "--proc", "/proc",
    ...empty(away), ...same("--ro-bind", names),
    "--bind", jail.tmp, "/tmp", "--dir", home,
    ...same("--ro-bind", seen), ...same("--bind", jail.writable.filter(exists)),
    ...same("--bind", [root]), ...empty(masked),
    // Con su propio montaje no se puede cambiar de sitio para poner otra en su lugar.
    ...same("--bind", jail.pinned.filter(exists)), ...same("--ro-bind", jail.frozen.filter(exists)),
    "--unsetenv", "SSH_AUTH_SOCK", "--unsetenv", "DBUS_SESSION_BUS_ADDRESS", "--chdir", jail.cwd
  ];
}

export function jailed(args: string[], command: string): string {
  return "exec bwrap " + args.map((one: string): string => shellQuote(one)).join(" ") + " -- /bin/sh -c " + shellQuote(command);
}
