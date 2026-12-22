// Los tokens gastados en la sesión y cómo va la suscripción, si el proveedor lo dice.
import { signal } from "easy-ui/ui";
import { parseInt } from "estatic:number";
import { saveNote } from "./state";

export interface Spent { context: number; input: number; output: number; }
// percent: usado (0-100). reset: cuándo se renueva, en segundos Unix (0: no se sabe).
export interface Quota { name: string; percent: number; reset: number; }

const nothing: Spent = { context: 0, input: 0, output: 0 };
const noQuotas: Quota[] = [];

export const spent = signal<Spent>(nothing);
/** Vacía si el proveedor no informa. */
export const quotas = signal<Quota[]>(noQuotas);
/** Cambia cada minuto: para que "se renueva en…" no se quede parado. */
export const minute = signal<number>(0);

// Lo de la petición en curso. Hay servidores que repiten el uso en cada trozo, así
// que solo cuenta lo último que digan.
let request: number[] = [];
let reported: Quota[] = [];

export function tickMinute(): void { minute.set(Math.floor(Date.now() / 60000)); }

export function beginRequest(): void {
  request = [];
  reported = [];
}

export function noteUsage(text: string): void { request = text.split(" ").map((n: string): number => parseInt(n)); }

export function noteQuota(text: string): void {
  const fields: string[] = text.split("\n");
  reported.push({ name: fields[0], percent: parseInt(fields[1]), reset: parseInt(fields[2]) });
}

function save(): void {
  const s: Spent = spent.peek();
  saveNote("usage", `${s.context} ${s.input} ${s.output}`);
}

// Suma lo de la petición que acaba de terminar.
export function endRequest(): void {
  if (reported.length > 0) { tickMinute(); quotas.set(reported); }
  if (request.length >= 2) {
    const s: Spent = spent.peek();
    spent.set({ context: request[0], input: s.input + request[0], output: s.output + request[1] });
    save();
  }
  beginRequest();
}

// Lo que gastó un agente encargado: suma, pero no ocupa este contexto.
export function addSpent(input: number, output: number): void {
  const s: Spent = spent.peek();
  spent.set({ context: s.context, input: s.input + input, output: s.output + output });
  save();
}

// Tras compactar: el contexto empieza de nuevo, lo gastado no.
export function emptyContext(): void {
  const s: Spent = spent.peek();
  spent.set({ context: 0, input: s.input, output: s.output });
  save();
}

/** Al cambiar de proveedor: lo que se sabía era de otra suscripción. */
export function clearQuotas(): void { if (quotas.peek().length > 0) quotas.set(noQuotas); }

export function resetUsage(): void { spent.set(nothing); }

// Lo guardado con la sesión ("" si es de una versión anterior).
export function restoreUsage(text: string): void {
  const n: number[] = text.split(" ").map((part: string): number => parseInt(part));
  if (n.length >= 3) spent.set({ context: n[0], input: n[1], output: n[2] });
}
