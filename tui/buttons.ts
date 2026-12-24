// Los botones de los plugins, al pie de la pantalla: servicios "button:<nombre>". Con la carga
// vacía responden lo que pone el botón; con "press", los registros de lo que hay que hacer
// (ver actions.ts), por ejemplo abrir su ventana.
import { signal } from "easy-ui/ui";
import { callService, servicesOf } from "./registry";

export interface PluginButton { service: string; label: string; }
const none: PluginButton[] = [];
export const buttons = signal<PluginButton[]>(none);

export function refreshButtons(): void {
  buttons.set(servicesOf("button:").map((name: string): PluginButton => {
    const label = callService("button:" + name, "");
    return { service: "button:" + name, label: label.isOk() ? label.value().split("\n")[0] : name };
  }));
}
