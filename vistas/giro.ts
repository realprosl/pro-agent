// El spinner de lo que está en marcha. En el terminal un plugin no tiene animaciones: la figura sale de
// la hora que le pasa el núcleo.
import { View, theme, Spinner, Text } from "easy-ui/ui";
import { enWeb } from "./estilos";

const frames: string[] = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export function Giro(now: number): View {
  return enWeb() ? Spinner({}) : Text(frames[Math.floor(now / 80) % frames.length], { color: theme().primary });
}
