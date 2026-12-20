// Lo que va pasando, contado a quien lo quiera seguir (--progress). Sin nadie escuchando no
// cuesta nada. Tipos: reasoning y text (a trozos), tool ("nombre argumentos"), result, info,
// retry, error y agent (un paso de un agente encargado, tal como él lo escribió).
let watched: boolean = false;
let sink: (kind: string, text: string) => void = (kind: string, text: string): void => {};

export function onProgress(listener: (kind: string, text: string) => void): void {
  sink = listener;
  watched = true;
}

export function report(kind: string, text: string): void {
  if (watched == false) return;
  const tell = sink;
  tell(kind, text);
}
