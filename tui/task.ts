// Cómo va una orden larga de un plugin (instalar, compilar, descargar). La orden lo dice
// escribiendo líneas en el descriptor 3, que no se mezclan con su salida:
//
//   echo "45 compilando" >&3          el porcentaje y qué está haciendo
//   echo "- descargando" >&3          sin porcentaje, si no se sabe
import { signal } from "easy-ui/ui";
import { clean } from "./wrap";
import { Step, parseStep } from "./task_format";

const noStep: Step = { text: "", percent: -1 };

/** Lo último que ha dicho; text es "" si no ha dicho nada. */
export const step = signal<Step>(noStep);
/** Segundos desde que empezó la orden. Solo corre si va diciendo algo. */
export const elapsed = signal<number>(0);

let startedAt: number = 0;

export function beginTask(): void {
  startedAt = Date.now();
  step.set(noStep);
  elapsed.set(0);
}

export function endTask(): void { step.set(noStep); }

// Llamar periódicamente.
export function tickTask(): void {
  if (step.peek().text.length == 0) return;
  const seconds: number = Math.floor((Date.now() - startedAt) / 1000);
  if (seconds != elapsed.peek()) elapsed.set(seconds);
}

// Una línea del descriptor 3. Devuelve false si no es un aviso de progreso.
export function readStep(line: string): boolean {
  const said: Step = parseStep(clean(line));
  if (said.text.length == 0) return false;
  if (step.peek().text != said.text || step.peek().percent != said.percent) step.set(said);
  tickTask();
  return true;
}
