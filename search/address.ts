// Direcciones de internet: compararlas, encontrarlas en un texto y saber de qué sitio son.

/** Sin https://, sin la barra final y sin lo que va tras #. */
export function plainUrl(url: string): string {
  let out: string = url.includes("#") ? url.substring(0, url.indexOf("#")) : url;
  if (out.startsWith("https://")) out = out.substring(8);
  else if (out.startsWith("http://")) out = out.substring(7);
  return out.endsWith("/") ? out.substring(0, out.length - 1) : out;
}

/** Los trozos de un texto que pueden ser una dirección, como los deja plainUrl. */
export function addresses(text: string): string[] {
  let flat: string = text;
  for (const mark of ["\n", "\t", "\r", "<", ">", "\"", "'", "`", "(", ")", "[", "]", "|"]) flat = flat.replaceAll(mark, " ");
  return flat.split(" ").filter((word: string): boolean => word.includes(".") && word.length > 3).map((word: string): string => {
    let end: number = word.length;
    while (end > 0 && ".,;:!?".includes(word.charAt(end - 1))) end = end - 1;
    return plainUrl(word.substring(0, end));
  });
}

/** El sitio de una dirección completa, en minúsculas; "" si está escrita de forma que no es seguro cuál es. */
export function siteOf(url: string): string {
  if (url.startsWith("https://") == false && url.startsWith("http://") == false) return "";
  let host: string = plainUrl(url);
  for (const mark of ["/", "?"]) { if (host.includes(mark)) host = host.substring(0, host.indexOf(mark)); }
  if (host.includes("@")) return "";
  if (host.includes(":")) host = host.substring(0, host.indexOf(":"));
  host = host.toLowerCase();
  if (host.endsWith(".")) host = host.substring(0, host.length - 1);
  if (host.length == 0 || host.startsWith(".") || host.includes("..")) return "";
  for (let i = 0; i < host.length; i++) {
    const c: number = host.charCodeAt(i);
    if (((c >= 48 && c <= 57) || (c >= 97 && c <= 122) || c >= 128 || c == 45 || c == 46 || c == 95) == false) return "";
  }
  return host;
}

/** Un sitio incluye los que cuelgan de él: example.com vale para docs.example.com. */
export function siteMatches(pattern: string, site: string): boolean {
  if (pattern.length == 0) return true;
  if (site.length == 0) return false;
  let wanted: string = pattern.toLowerCase();
  if (wanted.startsWith("*.")) wanted = wanted.substring(2);
  return site == wanted || site.endsWith("." + wanted);
}

/** Lo de este equipo o su red: los buscadores no llegan, y el nombre no tiene por qué salir de aquí. */
export function isPrivate(site: string): boolean {
  return site.includes(".") == false || ["127.", "10.", "192.168.", "169.254.", "0."].some((start: string): boolean => site.startsWith(start))
    || [".local", ".localhost", ".internal", ".lan"].some((end: string): boolean => site.endsWith(end));
}
