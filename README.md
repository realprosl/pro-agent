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
| `ctrl+v` | pega una imagen (o texto) del portapapeles |
| `ctrl+x` | quita el último adjunto |
| `ctrl+c` | salir |

Órdenes: `/help`, `/new`, `/compact`, `/model [nombre]`, `/tools`, `/plugin`, `/clear`, `/quit`, y las que
añadan los plugins (`/skill`, `/attach`).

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
`agent.ts` (bucle), `state.ts` (mensajes, historial y sesiones), `registry.ts` (plugins), `plugin_commands.ts` (`/plugin` y las órdenes de los plugins), `system.ts` (prompt del
sistema), `proc.ts` (procesos). Fuera del núcleo, `skills/` es la lógica del plugin de skills. Lo que cambia en pantalla va en señales de easy-tui, y solo se repinta el componente que las lee.

En el borde del recuadro de escribir están el modelo y la carpeta de trabajo.

## Lo que se gasta

Al pie, en una fila, hay dos componentes (`tui/componentes/uso.ts`):

- **Tokens**: enviados (↑) y recibidos (↓) en la sesión, y lo que ocupa el contexto (`ctx`).
  Se recupera con `--continue`. Una respuesta cancelada con `esc` no suma: el proveedor no llega a decir cuánto fue.
- **Suscripción**: cuánto llevas usado de cada ventana (`5h`, `7d`…) y cuánto falta para que se renueve. Solo sale si el
  proveedor lo manda en sus cabeceras (`x-codex-*`, `anthropic-ratelimit-unified-*`) y hace falta curl 7.84.

## Imágenes y archivos

Lo hace el plugin `attach`:

- **Imágenes** (PNG, JPEG, GIF, WebP, hasta 10 MB): `ctrl+v` con una captura en el portapapeles, o suelta el
  fichero en la ventana. Hace falta `wl-clipboard` (Wayland) o `xclip` (X11); en macOS, nada. Por SSH el
  portapapeles no se puede leer. Se guardan en `~/.pro-agent/attachments` y no se borran solas.
- **Archivos**: `@ruta` en el mensaje (`@"con espacios"`), `/attach ruta` o soltándolo en la ventana. El texto
  va en el mensaje; de un binario, solo dónde está.
- Pegar varias líneas no envía nada. Un texto muy largo va como adjunto.
- Si el modelo no admite imágenes, avisa y repite el mensaje sin ellas.

Para dictar con otro programa, que **pegue** el texto en vez de teclearlo: así un salto de línea no lo envía y
una «y» no contesta a un permiso.

## Skills

El plugin `skills` usa carpetas con un `SKILL.md` ([agentskills.io](https://agentskills.io/specification)).
El modelo ve solo el nombre y la descripción; carga el resto cuando le hace falta.

```
/skill                                        las que hay
/skill install usuario/repo [nombre | *]      desde GitHub (si hay varias, las enseña)
/skill install https://github.com/…/tree/main/skills/pdf
/skill install ./carpeta --project            en .agents/skills del proyecto
/skill nombre petición                        usar una
/skill remove nombre [--project]
```

Se buscan, por orden de prioridad, en `.pro-agent/skills` y `.agents/skills` del proyecto y en esas
mismas carpetas de tu usuario. Se instalan en `~/.pro-agent/skills`. Una skill son instrucciones de
otra persona para tu agente: léela antes. Su código solo se ejecuta con `bash`, que pide permiso
(`allowed-tools` no se tiene en cuenta). Las del proyecto se cargan solas, como `AGENTS.md`.

## Requisitos

Un `etsc` con `--shared`, `@dlexport` y `estatic:dynlib`, `g++` y `curl`. Pruebas: `./test.sh`
(además necesita `python3`).

## Escribir un plugin

Un plugin es una **lógica** y, si la necesita, una **vista**. Es un fichero `.ts` en `plugins/` que exporta
con `@dlexport`:

- `plugin_info()` → `nombre\nservicios separados por comas\ndescripciones`.
- `plugin_configure(opciones)` (opcional): recibe las opciones del `.conf`.
- `plugin_schema()` (herramientas): su definición JSON (`name`, `description`, `parameters`).
- `plugin_call(servicio, carga)`: la lógica, obligatoria. Atiende un servicio; los errores van en el `Result`.
- `plugin_view(superficie, servicio, carga)` (opcional): la vista. Para `terminal` devuelve registros de
  `views.ts` (`title`, `command`, `add`, `del`, `plain`, `dim`) y el núcleo los pinta. `html` está reservada
  para un trozo de HTML: todavía no hay ninguna superficie que la pida. Con `""`, o sin vista, se enseña
  el texto tal cual.

`./build.sh` compila todos; cada línea `plugin` del `.conf` carga uno. Con el agente en marcha:

```
/plugin                              los que hay y qué ofrecen
/plugin load ruta.so [--replace]     añadir uno, o cambiar el que ofrece lo mismo
/plugin reload nombre                tras recompilarlo
/plugin unload nombre
```

- `tool:<nombre>` recibe los argumentos en JSON y responde `done\n<resultado>` o
  `exec\n<segundos>\n<orden>` (la ejecuta el núcleo sin bloquear la interfaz).
- `prompt:<nombre>` devuelve un trozo del prompt del sistema.
- `start:<nombre>` devuelve una línea para la pantalla de inicio.
- `input:paste`, `input:clipboard` e `input:message` ven lo pegado, `ctrl+v` y el texto al enviarlo, y responden con
  registros `image`, `file`, `text` o `error` (ver `tui/attachments.ts`).
- `command:<nombre>` atiende la orden `/<nombre>`: recibe registros (`args` y, tras un `exec`, `result`) y
  responde `done\n<texto>`, `send\n<mensaje para el modelo>`, `attach\n<registros>` o `exec\n<segundos>\n<orden>`.
- El modelo ofrece `llm:request`, `llm:event` y `llm:model` (ver `plugins/llm_openai.ts`; sus registros `usage` y
  `quota` alimentan el pie). Si ofrece
  `llm:secrets`, las variables que devuelva se quitan del entorno de `bash`.

## Límites y seguridad

- Un plugin es **código nativo con todos los permisos del proceso**: carga solo plugins de
  confianza. Por eso nunca se carga un `.conf` de la carpeta de trabajo por su cuenta.
- `/plugin load` solo lo escribe la persona; el modelo no puede cargar plugins por su cuenta. Solo Linux y macOS (probado en Linux).
