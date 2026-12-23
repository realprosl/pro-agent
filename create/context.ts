// Lo que el modelo tiene que saber para escribir un plugin de pro-agent: los pasos, qué hay ya y la guía
// (docs/plugins.md, que es la única descripción de Estatic y de los servicios). Lo usa plugins/plugin_create.ts.

/** Un plugin de los que hay, puesto o quitado. */
export interface Known { name: string; detail: string; }

// Un plugin de verdad de cada clase, para leerlo con show.
const examples: string[][] = [
  ["una orden con subórdenes y lista para elegir", "models"],
  ["una herramienta para el modelo", "grep"],
  ["un panel alimentado por un proceso", "git"],
  ["una ventana flotante, con teclas y una tecla que la abre", "manager"],
  ["un gancho que se entera de lo que hace el agente", "audit"],
  ["un gancho que decide si se pregunta", "permissions"],
  ["algo que añade al prompt del sistema", "skills"],
  ["autocompletado", "complete"],
  ["una parte de la pantalla", "status"],
];

const steps: string = `# Crear un plugin de pro-agent

La persona ha pedido con /plugin-create un plugin para este mismo programa. Hasta que esté instalado, tu trabajo es ese:

1. Si falta un dato que cambia lo que hay que hacer, pregúntalo antes. Lo demás decídelo tú y dilo.
2. Elige en la guía de abajo los servicios que hacen falta, los menos posibles. Mira antes un plugin parecido: herramienta plugin con show.
3. Escribe un solo fichero en Estatic, no en TypeScript de Node: sin node:, sin npm, sin try ni any. Nada de C++.
4. Los componentes se componen anidando los hijos y con map para las listas; no se van añadiendo a un array.
5. Mándalo con la herramienta plugin (name y code). No lo escribas con write ni lo compiles con bash: la herramienta comprueba los tipos,
   lo enseña y pregunta a la persona, que es quien decide.
6. Si hay errores, corrígelos con name, oldText y newText y vuelve a mandarlo hasta que compile. Si la persona dice que no, pregúntale qué cambia.
7. Cuando esté instalado, di en dos o tres líneas cómo se usa y que se quita con /plugin remove y su nombre.

Haz entero lo que se pide: no dejes partes para después. Lo que la guía no permita, dilo en vez de inventarte un servicio.`;

/** Todo junto, para el prompt del sistema. */
export function context(guide: string, known: Known[]): string {
  return steps
    + "\n\nPara leer con show, según lo que se parezca:\n" + examples.map((row: string[]): string => "- " + row[0] + ": " + row[1]).join("\n")
    + "\n\nPlugins que ya hay. No repitas su nombre ni sus órdenes, herramientas o teclas:\n" + known.map((one: Known): string => "- " + one.name + ": " + one.detail).join("\n")
    + "\n\n" + guide.trim();
}
