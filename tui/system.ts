// El prompt del sistema: una parte fija (base, carpeta, AGENTS.md) y la de los plugins.
import { promptSections, refreshSchemas } from "./registry";
import { filterPrompt } from "./hooks";
import { setSystemPrompt } from "./agent";
import { replaceSystem } from "./state";

let fixed: string = "";

export function setBasePrompt(text: string): void { fixed = text; }

// Tras cargar un plugin o ejecutar una orden suya: lo que el modelo sabe de ellos.
export function refreshSystem(): string {
  refreshSchemas();
  const text: string = filterPrompt(fixed + promptSections());
  setSystemPrompt(text);
  replaceSystem(text);
  return text;
}
