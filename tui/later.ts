// Dejar algo para la vuelta siguiente sin perder qué pantalla lo ha pedido. Puede haber varias a la vez
// (el terminal, la web, otros equipos), y /quit o /projects son cosa de la de quien los escribe.
import { Root, activeRoot, enterRoot } from "easy-ui/lib/core/component";

export function later(work: () => void): void {
  const screen: rc<Root> = activeRoot();
  setTimeout(() => {
    const before: rc<Root> = enterRoot(screen);
    work();
    enterRoot(before);
  }, 0);
}
