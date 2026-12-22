// Lo que dice una orden larga por el descriptor 3 (ver task.ts), sin nada de pantalla.
import { parseInt } from "estatic:number";

export interface Step { text: string; percent: number; }   // percent: -1 si no se sabe

// "45 compilando" o "- descargando". Con text "" si la línea no es un aviso.
export function parseStep(line: string): Step {
  const none: Step = { text: "", percent: -1 };
  const space: number = line.indexOf(" ");
  if (space <= 0) return none;
  const first: string = line.substring(0, space);
  const text: string = line.substring(space + 1).trim();
  if (first == "-") return { text: text, percent: -1 };
  const digits: boolean = first.length <= 3 && first.split("").every((c: string): boolean => c >= "0" && c <= "9");
  return digits ? { text: text, percent: Math.min(100, parseInt(first)) } : none;
}

// 5 → "0:05", 3723 → "1:02:03"
export function clock(seconds: number): string {
  const two = (n: number): string => `${n}`.padStart(2, "0");
  const minutes: number = Math.floor(seconds / 60);
  const rest: string = two(seconds % 60);
  return minutes < 60 ? `${minutes}:${rest}` : `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${rest}`;
}
