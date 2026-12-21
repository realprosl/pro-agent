// Pinta una respuesta en Markdown (lo lee ../markdown).
import { View, theme, FILL, Column, Row, Text, Paragraph, Divider } from "easy-ui/ui";
import { Block, Span, blocks, spans } from "../markdown";
import { clase } from "../estilos";
import { Margen } from "./dibujo";

const reset: string = "\x1b[0m";

function styleOf(kind: string): string {
  if (kind == "bold") return "\x1b[1m";
  if (kind == "italic") return "\x1b[3m";
  return kind == "code" ? "" + theme().accent : "";
}

// El texto con sus colores dentro. `base` es el estilo de todo el bloque; se repone en cada
// palabra, porque quien lo pinta puede partir la línea entre dos.
function Frase(text: string, base: string): View {
  const words = (span: Span): string => {
    const style: string = base + styleOf(span.kind);
    return style.length == 0 ? span.text : span.text.split(" ").map((word: string): string => word.length == 0 ? "" : style + word + reset).join(" ");
  };
  return Paragraph({}, spans(text).map(words).join(""));
}

function Bloque(b: Block): View {
  const t = theme();
  if (b.kind == "rule") return Divider({ width: 40 });
  if (b.kind == "code") return Row({ gap: 0, style: clase("codigo bloque") }, Text("  "), Text(b.text, { color: t.accent, wrap: true }));
  if (b.kind == "title") return Column({ width: FILL, style: clase("titulo") }, Frase(b.text, `\x1b[1m${t.primary}`));
  if (b.kind == "quote") return Margen(b.first, Frase(b.text, `${t.muted}`));
  if (b.first.length == 0) return b.text.length == 0 ? Text("") : Frase(b.text, "");
  return Row({ gap: 0 }, Text(b.first), Frase(b.text, ""));
}

export function Markdown(source: string): View {
  return Column({ width: FILL, style: clase("respuesta") }, ...blocks(source).map(Bloque));
}
