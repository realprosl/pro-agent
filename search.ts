// Lo común de las herramientas de búsqueda: las órdenes se arman aquí y las ejecuta
// el núcleo. Con ripgrep si está (respeta .gitignore) y, si no, con grep y find.

const maxResults: string = "200";

// Recorta líneas y resultados, y dice si hay más o ninguno. $1 va delante de cada línea.
export function limited(prefix: string): string {
  return "PREFIX=" + prefix + " awk '{ sub(/^\\.\\//, \"\") } NR <= " + maxResults + " { print ENVIRON[\"PREFIX\"] substr($0, 1, 400) } NR > " + maxResults
    + " { print \"[hay más; acota la búsqueda]\"; exit } END { if (NR == 0) print \"(sin resultados)\" }'";
}

const special: string = "\\.+()[]^$|";

// Un patrón de rutas como expresión regular extendida: ** cruza carpetas, * y ? no, y
// {a,b} son alternativas. Sin "/" vale en cualquier carpeta.
export function globRegex(pattern: string): string {
  let out: string = pattern.includes("/") ? "^" : "^(.*/)?";
  let depth: number = 0;
  let i: number = pattern.startsWith("./") ? 2 : 0;
  while (i < pattern.length) {
    const c: string = pattern.charAt(i);
    if (pattern.substring(i, i + 3) == "**/") { out = out + "(.*/)?"; i = i + 3; continue; }
    if (pattern.substring(i, i + 2) == "**") { out = out + ".*"; i = i + 2; continue; }
    if (c == "*") out = out + "[^/]*";
    else if (c == "?") out = out + "[^/]";
    else if (c == "{") { out = out + "("; depth = depth + 1; }
    else if (c == "}" && depth > 0) { out = out + ")"; depth = depth - 1; }
    else if (c == "," && depth > 0) out = out + "|";
    else out = out + (special.includes(c) || c == "{" || c == "}" ? "\\" + c : c);
    i = i + 1;
  }
  return out + "$";
}
