# pro-agent: agente de programación en la terminal, con plugins, en Estatic

Un agente al estilo [Pi](https://pi.dev) donde el modelo y las herramientas son **plugins**: librerías
dinámicas escritas solo en Estatic (`etsc build --shared`, funciones marcadas con `@dlexport`) que se
cargan con la biblioteca estándar `estatic:dynlib`. La interfaz usa
[easy-tui](https://github.com/realprosl/easy-tui). El núcleo (`tui/`, `host.ts`) carga los plugins,
lleva el bucle *modelo → herramienta → modelo*, las sesiones y los procesos (`curl` y `bash`).

## Uso

```bash
etsc install                      # descarga easy-tui
./build.sh                        # plugins
etsc build --release              # build/pro-agent
export DEEPSEEK_API_KEY=...
cd ~/mi-proyecto && /ruta/a/pro-agent/build/pro-agent      # --continue recupera la última sesión
```

| Teclas | |
|---|---|
| `enter` | envía (si está trabajando, se pone en cola) |
| `alt+enter` o `\` al final | otra línea |
| `esc` | cancela la respuesta o la orden en marcha |
| `y` / `a` / `n` | permitir una vez / siempre en la sesión / no |
| `pgup` `pgdn` | desplazar |
| `↑` `↓` | historial |
| `ctrl+o` | salida completa de las herramientas |
| `ctrl+c` | salir |

Órdenes: `/help`, `/new`, `/compact`, `/model [nombre]`, `/tools`, `/clear`, `/quit`.

- **Cualquier API compatible con OpenAI**, solo con variables de entorno:

  ```bash
  export OPENAI_BASE_URL=https://api.openai.com/v1   # la URL hasta antes de /chat/completions
  export OPENAI_API_KEY=...                          # opcional en servidores locales
  export OPENAI_MODEL=...                            # nombre del modelo en ese proveedor
  ```

  Sin `OPENAI_BASE_URL` se usa lo de `tui.conf` (DeepSeek).
- Si el proveedor está saturado o se cae la conexión, reintenta hasta 4 veces (respeta `Retry-After`;
  `esc` cancela la espera). Si al final falla, lo que estaba en cola vuelve a la entrada.
- Se configura en `tui.conf` (modelo, URL, variable de la clave, qué herramientas piden permiso).
  Vale cualquier API compatible con `/chat/completions` con `tools`. `--yes` no pregunta nada.
- Lee `AGENTS.md` de la carpeta de trabajo.
- Las sesiones se guardan en `~/.pro-agent/sessions/`. **Contienen lo que el agente leyó y ejecutó.**
- `read`, `write` y `edit` no salen de la carpeta de trabajo. `bash` **no está aislado**: tiene tus
  permisos, por eso pregunta antes. No recibe en su entorno las claves del modelo (`option share_key on`
  se las deja), pero eso evita descuidos, no un ataque: sigue pudiendo leer otros procesos tuyos.
- Probado en Linux contra un servidor falso, no contra la API real.

Módulos: `main.ts` (arranque), `app.ts` (reparto de la pantalla y atajos generales), `componentes/` (un componente por parte de la pantalla), `ui.ts` (lo que comparten: lo escrito, el desplazamiento…), `wrap.ts` (ajuste de línea),
`agent.ts` (bucle), `state.ts` (mensajes, historial y sesiones), `registry.ts` (plugins), `proc.ts` (procesos). Lo que cambia en pantalla va en señales de easy-tui, y solo se repinta el componente que las lee.

## Requisitos

Un `etsc` con `--shared`, `@dlexport` y `estatic:dynlib`, `g++` y `curl`. Pruebas: `./test.sh`
(además necesita `python3`).

## Escribir un plugin

Un fichero `.ts` en `plugins/` que exporta con `@dlexport`:

- `plugin_info()` → `nombre\nservicios separados por comas\ndescripciones`.
- `plugin_configure(opciones)` (opcional): recibe las opciones del `.conf`.
- `plugin_schema()` (herramientas): su definición JSON (`name`, `description`, `parameters`).
- `plugin_call(servicio, carga)`: atiende un servicio. Los errores van en el `Result`.

`./build.sh` compila todos; cada línea `plugin` del `.conf` carga uno.

- `tool:<nombre>` recibe los argumentos en JSON y responde `done\n<resultado>` o
  `exec\n<segundos>\n<orden>` (la ejecuta el núcleo sin bloquear la interfaz).
- El modelo ofrece `llm:request`, `llm:event` y `llm:model` (ver `plugins/llm_openai.ts`). Si ofrece
  `llm:secrets`, las variables que devuelva se quitan del entorno de `bash`.

## Límites y seguridad

- Un plugin es **código nativo con todos los permisos del proceso**: carga solo plugins de
  confianza. Por eso nunca se carga un `.conf` de la carpeta de trabajo por su cuenta.
- Los plugins se cargan una vez al arrancar. Solo Linux y macOS (probado en Linux).
