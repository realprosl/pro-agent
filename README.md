# pro-agent: agente de programación en la terminal, con plugins, en Estatic

Un agente al estilo [Pi](https://pi.dev) donde el modelo y las herramientas son **plugins**: librerías
dinámicas escritas solo en Estatic (`etsc build --shared`, funciones marcadas con `@dlexport`) que se
cargan con la biblioteca estándar `estatic:dynlib`. La interfaz usa
[easy-ui](https://github.com/realprosl/easy-ui), y se ve en el terminal o en el navegador. El núcleo (`tui/`, `host.ts`) carga los plugins,
lleva el bucle *modelo → herramienta → modelo*, las sesiones y los procesos (`curl` y `bash`).

<p align="center"><img src="docs/img/demo.gif" width="820" alt="pro-agent en el terminal: ejecuta las pruebas, encuentra el fallo, pide permiso para corregirlo y comprueba que pasan"></p>

## Uso

```bash
./install.sh                      # lo compila todo y prepara Whisper para dictar (--no-voice: sin Whisper)
export DEEPSEEK_API_KEY=...
cd ~/mi-proyecto && /ruta/a/pro-agent/build/pro-agent      # --continue recupera la última sesión
```

La primera vez tarda varios minutos, más en un equipo modesto. No uses `--tree` con poca memoria: compila todo como un solo fichero y
llega a casi 3 GB. Paso a paso, `install.sh` hace `etsc install` (easy-ui y la librería de WhatsApp), `./build.sh` (los plugins y
`build/whatsapp-bridge`), `etsc build --release` (`build/pro-agent`) y lo mismo que `/voice install`. Si Whisper no se puede
preparar, avisa y lo demás queda listo.

### Ya compilado, para Linux x86 de 64 bits

Para un equipo lento: lo compila GitHub al pedirlo y llega la carpeta lista, con el programa, todos los plugins y `tui.conf`. No hace falta `etsc`.

```bash
curl -fsSL https://raw.githubusercontent.com/realprosl/pro-agent/main/descargar.sh | bash
./pro-agent/build/pro-agent
```

- Tarda unos 6 minutos (unos 5 más si hay versión nueva de `etsc`); si ese commit ya estaba compilado, se descarga sin esperar. Para **actualizar**, `./descargar.sh` dentro de la carpeta. Conserva
  lo que hayas cambiado en `tui.conf`; si choca con lo nuevo, manda lo nuevo y lo tuyo queda en `tui.conf.antes`.
- Para pedirlo, git tiene que poder escribir en el repositorio (https o ssh). Si no puede, dice qué botón pulsar en la web y espera.
- Para dictar, trae Whisper ya compilado y descarga su modelo la primera vez (547 MB, en `~/.pro-agent/voice`). `--no-voice` lo evita, y
  `/voice install` lo hace después.
- `--publicado` descarga lo último que haya, sin compilar. Es lo mismo que
  `git clone --depth 1 -b linux-x64 https://github.com/realprosl/pro-agent`.
- `--rama nombre` compila otra rama, para probarla antes de fusionarla (tiene que llevar ya esta action). Se publica en `linux-x64-nombre`.
- Funciona con glibc 2.35 o posterior (Ubuntu 22.04, Debian 12…), `libstdc++` y `curl`. `/plugin install` sí necesita `etsc` y un compilador de C++.

Lo hacen `.github/workflows/paquete-linux.yml` y `paquete/`. Compila lo que haya en `plugins/*.ts`: al añadir, quitar o unir plugins no hay
que tocarlos. Si `tui.conf` carga uno que no existe, falla y se queda publicado lo anterior.

| Teclas | |
|---|---|
| `enter` | envía (si está trabajando, se pone en cola) |
| `alt+enter` o `\` al final | otra línea |
| `esc` | cancela la respuesta o la orden en marcha |
| `y` / `a` / `p` / `n` | permitir una vez / siempre en la sesión / siempre en el proyecto / no |
| `re pág` `av pág` | subir y bajar por la conversación, página a página (`Fn`+`↑`/`↓` en muchos portátiles). Si hay más de lo que cabe, sale una barra a la derecha |
| `mayús+↑` `mayús+↓` | lo mismo, línea a línea. En el navegador, la rueda del ratón |
| `↑` `↓` | historial |
| `ctrl+o` | salida completa de las herramientas |
| `ctrl+b` | enseña u oculta la barra de la derecha |
| `ctrl+v` | pega una imagen (o texto) del portapapeles |
| `/` y `@` | enseñan lo que se puede poner: órdenes, modelos detrás de `/model`, skills detrás de `/skill` y ficheros detrás de `@`. `↑`/`↓` mueven la marca, `tab` la escribe, `enter` la elige y `esc` cierra la lista (en el navegador también se pulsa, y no hay `tab`) |
| `ctrl+p` | poner y quitar plugins |
| `alt+`letra | quita o pone uno (ver [Poner y quitar plugins](#poner-y-quitar-plugins)) |
| `ctrl+x` | quita el último adjunto |
| `ctrl+r`, o play/pausa en los cascos | dictar (ver [Voz](#voz)) |
| `ctrl+c` | salir |

Órdenes: `/help`, `/new`, `/compact [qué conservar]`, `/model [nombre]`, `/models`, `/tools`, `/plugin`, `/web`, `/clear`, `/quit`, y las que
añadan los plugins (`/skill`, `/attach`, `/permissions`, `/plugin-create`).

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
- `read`, `write` y `edit` no salen de la carpeta de trabajo. `bash` va en una **jaula** si hay bubblewrap (ver [Seguridad](#seguridad));
  sin ella tiene tus permisos. En los dos casos pregunta antes de lo delicado (ver [Permisos](#permisos)). No recibe en su entorno las claves del modelo (`option share_key on`
  se las deja), pero eso evita descuidos, no un ataque: sigue pudiendo leer otros procesos tuyos.
- Probado en Linux contra un servidor falso, no contra la API real.

Módulos: `main.ts` (arranque), `app.ts` (reparto de la pantalla y atajos generales), `componentes/` (los sitios de la pantalla, y `pieza.ts`, que pone lo que dibujan los plugins), `pieces.ts` (qué se les cuenta y qué pueden pedir), `line_mode.ts` (por la entrada y la salida), `restart.ts` (el cambio de uno a otro), `ui.ts` (lo que comparten: lo escrito, el desplazamiento…), `wrap.ts` (ajuste de línea),
`agent.ts` (bucle), `state.ts` (mensajes, historial y sesiones), `registry.ts` (plugins), `plugin_commands.ts` (`/plugin` y las órdenes de los plugins), `plugin_install.ts` (`/plugin install`), `proposal.ts` (los que propone el agente), `panels.ts` (paneles de los plugins), `buttons.ts` (sus botones), `shortcuts.ts` (los atajos de los plugins), `grid.ts` y `layout.ts` (la matriz de la pantalla; la pinta `componentes/rejilla.ts`), `callback.ts` (la vuelta del navegador), `listen.ts` (dictar desde otro equipo), `later.ts` (dejar algo para después sin perder qué pantalla lo pide), `hooks.ts` (ganchos), `output.ts` (salidas largas), `subagent.ts` (lanza un agente encargado), `subagents.ts` (los que ha habido, para la barra), `headless.ts` (`-p`), `progress.ts` y `progress_format.ts` (`--progress`), `system.ts` (prompt del
sistema), `proc.ts` (procesos), `task.ts` y `task_format.ts` (cómo va una orden larga), `estilos.ts` (lo propio de cada pantalla). `sources.ts` entiende de dónde se instala algo. `outcome.ts` dice en qué ha quedado una petición y `web/api.ts` reparte la API entre los plugins. Fuera del núcleo, `vistas/` son los componentes con los que dibujan los plugins de la pantalla, y `create/`, `skills/`, `permissions/` y `search/` (los buscadores) son la lógica de esos plugins. Lo que cambia en pantalla va en señales de easy-tui, y solo se repinta el componente que las lee.

En el borde del recuadro de escribir están el modelo y la carpeta de trabajo.

## En el navegador

```bash
pro-agent --web                  # en vez del terminal; --port 5000 para elegir el puerto
```

Desde el terminal, `/web` abre la misma sesión en el navegador y el terminal sigue
funcionando: lo que pasa en uno se ve en el otro. Lo dibujan los mismos plugins;
la web solo tiene su reparto (`web/app.ts`) y su CSS (`web/estilo.ts`).

<p align="center"><img src="docs/img/web.png" width="820" alt="La misma sesión en el navegador, con botones para contestar al permiso"></p>

- 🎤 dicta con el micrófono de ese equipo: al callar, o al pulsarlo otra vez, se transcribe y se escribe en el campo. El
  navegador pide permiso, y solo lo da con https o en `localhost`.
- Los permisos se contestan con botones o con las mismas teclas. Cada respuesta va con su
  pregunta: un clic tardío no puede aprobar la siguiente.
- Escucha solo en este equipo (puerto 4747 o el siguiente libre) y la dirección lleva una clave.
  **Quien la tenga puede ejecutar órdenes en este equipo**: no la compartas. Para usarlo desde
  otro equipo, `ssh -L 4747:127.0.0.1:4747 equipo`.
- Una imagen se adjunta pegándola, soltándola sobre la página o con 📎 (en el móvil, desde la
  galería o la cámara). Sube a este equipo y la trata el plugin `attach`, como en el terminal:
  otro tipo de archivo pasa a `@ruta`. Hasta 25 MB cada uno.
- Los paneles de los plugins se ven, con el tamaño del terminal si está abierto.


Un plugin puede tener un panel, que aparece al cargarlo y desaparece al quitarlo. El plugin `git` trae uno: la rama, lo que
va por delante (↑) y por detrás (↓), y los ficheros cambiados (mira cada 3 segundos; `option git_every`).

Cada plugin dice dónde prefiere ir; la última palabra es tuya, en `tui.conf` (o con una matriz: ver [Repartir la pantalla](#repartir-la-pantalla)):

```
option panel_git right      # en la barra de la derecha
option panel_git bottom     # encima del recuadro de escribir
option panel_git off        # no sale
```

## En un servidor

`pro-agent-server` deja pro-agent en un equipo que está siempre encendido, como un VPS, y se usa desde los
demás, por la web o desde el terminal. El agente trabaja con los archivos **del servidor**.

```bash
build/pro-agent-server --domain agente.ejemplo.com      # en el servidor
build/pro-agent-server --key                            # la clave para entrar
pro-agent --connect https://agente.ejemplo.com          # en tu ordenador; en el móvil, esa dirección
```

Se entra a la lista de proyectos. Cada uno es un pro-agent aparte, en su proceso, con su conversación: se arranca al
abrirlo y sigue trabajando aunque te vayas o abras otro. La lista dice cómo está cada uno (en espera, trabajando, pide
permiso, parado).

- **Añadir**: una carpeta del servidor (`/ruta`, `~/ruta`), un repositorio que se clona (`usuario/repo` o una dirección
  `https://`, `ssh://` o `git@`) o un nombre, y se crea la carpeta. Los nuevos van a `~/proyectos` (`--projects`).
  Clonar no pregunta nada: para los privados, git tiene que tener ya su clave en el servidor.
- `/projects` o `alt+p` vuelven a la lista (plugin `projects`). A uno se llega también directamente, por la web o con
  `--connect`: `https://agente.ejemplo.com/p/tienda`.
- **parar** lo cierra, con lo que estuviera haciendo; no vuelve a arrancar hasta que lo abras. **quitar de la lista** no
  borra nada. Los que estaban en marcha vuelven a arrancar con el servidor y siguen su última sesión.
- **Quien tenga la clave puede ejecutar órdenes en el servidor.** Se inventa la primera vez y se guarda en
  `~/.pro-agent/keys`; `--new-key` la cambia y, al reiniciar, echa a todos. La web la pide al entrar y deja una cookie
  de 30 días. `--connect` la pide la primera vez y la guarda en `~/.pro-agent/keys` de ese equipo. Diez fallos en diez
  minutos desde una dirección la dejan esperando.
- Los permisos se contestan desde cualquiera de las pantallas; si no hay nadie, esperan.
- ctrl+c y `/quit` cierran solo tu pantalla. Si se corta la red, `--connect` vuelve a conectar solo.
- `--connect` es un programa aparte, `build/pro-agent-connect`: se puede copiar solo a un equipo que no tenga
  pro-agent.
- **Dictar** graba con el micrófono de quien habla: el 🎤 de la web o `ctrl+r`, también con `--connect`. El sonido va al
  servidor y lo transcribe lo que diga su línea `voice`; en uno pequeño, mejor un servicio que Whisper ([Voz](#voz)).
- **Entrar en una cuenta** (`/chatgpt login`) abre la página en tu navegador. Si al final va a una dirección de `127.0.0.1` que
  no carga, cópiala y pégala donde escribes: no le llega al modelo.
- `ctrl+v` mira el portapapeles del servidor, y el botón de los cascos solo vale en el equipo donde corre pro-agent. Las
  imágenes se adjuntan desde la web.
- Para una sola carpeta, sin lista, `cd carpeta && pro-agent --serve`, con las mismas `--port`, `--host` y `--domain`.
  Su clave es la misma (`--server-key`, `--new-server-key`).

No cifra lo que manda, así que solo escucha en direcciones privadas: `127.0.0.1` o, con `--host`, la de tu red o la
de una red como Tailscale; en una pública no arranca. Para llegar desde internet, un proxy con HTTPS delante. Con
[Caddy](https://caddyserver.com), que saca él solo el certificado, basta este `/etc/caddy/Caddyfile`:

```
agente.ejemplo.com {
	reverse_proxy 127.0.0.1:4747
}
```

`--domain` tiene que ser ese nombre: las peticiones que llegan con otro se rechazan. El puerto 4747 no se abre
en el cortafuegos; solo el 80 y el 443.

Módulos: `server/main.ts` (arranque), `projects.ts` (la lista, en `~/.pro-agent/projects`), `children.ts` (los procesos) y
`pantalla.ts` (lo que se ve). Cada agente escucha solo en ese equipo, con una clave propia que le llega por su entrada.

## API

Con `pro-agent-server` (o `--serve`, o `--web`) otros programas pueden mandar tareas y consultar resultados. Va con la
misma dirección y la misma clave, en la cabecera `Authorization: Bearer <clave>`. Es cosa del plugin `api`.

```bash
clave="$(build/pro-agent-server --key)"          # en el servidor; fuera, guárdala donde guardes las demás
u=https://agente.ejemplo.com/p/tienda/api        # con --serve, https://agente.ejemplo.com/api
pide() { curl -sS -H "Authorization: Bearer $clave" "$@"; }

pide "$u/tasks?wait=600" -d '{"text": "pasa las pruebas y dime qué falla", "permissions": "deny"}'   # espera a que acabe
pide "$u/tasks" -d '{"text": "actualiza el README", "new": true}'                                    # {"id": 7, "state": "running", …}
pide -N "$u/tasks/7/events"                                                                          # lo que va haciendo
```

Lo de un proyecto, bajo `/p/<nombre>/api/`:

| | |
|---|---|
| `POST tasks` | Manda una tarea: `text` y, si se quiere, `new` (`true`: en otra conversación) y `permissions` (`ask`, esperar a que alguien conteste, o `deny`, decir que no a todo lo que pregunte). También vale el texto tal cual |
| `GET tasks` · `GET tasks/7` | Las últimas (`limit`, `state`) o una |
| `GET tasks/7/events` | Un objeto por línea según ocurre: `text`, `tool` (`name`, `args`), `result`, `permission` y, al final, `end` con la tarea |
| `DELETE tasks/7` | La cancela |
| `GET status` | Cómo está el agente, y el permiso que pide |
| `POST permission` | Lo contesta: `id`, el del permiso, y `answer`: `yes`, `no`, `session` o `project` |
| `GET sessions` · `GET sessions/3` | El [historial](#historial): las últimas, las que llevan unas palabras (`q`) o una entera |

Y en `/api/`, lo de todo el servidor: `sessions` y `tasks` de todos los proyectos (o `project=<nombre>`); `GET projects`,
`POST projects` (`source`: lo mismo que se escribe en la lista), `DELETE projects/tienda` (no borra su carpeta) y
`POST projects/tienda/start` o `stop`.

- `state` es `queued`, `running`, `permission`, `done`, `failed` o `cancelled`; `answer`, lo que contestó, y `error`, por qué
  falló. Con `wait=<segundos>` no se contesta hasta que acabe, pida un permiso o pase ese tiempo: 200 si ha acabado y 202
  si no. Los errores son `{"error": "…"}`; los de la clave (403) y los de un proyecto parado (502), texto.
- Una tarea es un mensaje más de la conversación del proyecto: se ve en las pantallas abiertas. Van de una en una, en
  orden. Las que esperaban siguen al reiniciar; la que estaba a medias queda como `failed`.
- Pedir algo a un proyecto lo arranca, salvo que lo hayas parado tú.
- Se guardan en `~/.pro-agent/api.db`, solo para ti y con las claves tapadas al acabar.
- **La clave de la API es la de entrar**: quien la tenga puede hacer de todo, también dar permisos.

## Modelos

Para elegir uno de la lista de un proveedor: `/model`, `más…`, el proveedor y el modelo. Se guarda solo y se empieza a usar.

<p align="center"><img src="docs/img/modelos.png" width="820" alt="La lista de /model, con los modelos guardados de varios proveedores"></p>

```
/models from                 los proveedores, primero los que tienen la clave puesta
/models from deepseek        los modelos de uno, los más nuevos primero
/models from openrouter/claude    solo los que lleven «claude»
/models from https://mi.servidor/v1 key=MI_CLAVE    cualquier otro compatible con OpenAI
```

- Conoce DeepSeek, OpenAI, Gemini, OpenRouter, Groq, Mistral, xAI, Together, Ollama y LM Studio (`models/catalog.ts`), y añade
  el de la configuración y los de los modelos guardados. La clave se lee de su variable (`DEEPSEEK_API_KEY`, `GROQ_API_KEY`…).
- **Si falta la clave**, al elegir el proveedor o el modelo sale una ventana para pegarla, y al guardarla sigue donde ibas. También con
  `/models key [proveedor]`, para cambiarla, y `/models key proveedor remove`, para quitarla. Queda en `~/.pro-agent/keys`, **sin cifrar**,
  en un fichero que solo lee tu usuario. No pasa por la conversación ni llega al entorno de `bash`. Una variable exportada manda sobre ella.
  En un móvil no hay dónde escribirla: hazlo desde un equipo con teclado.
- Si hay más de 40, deja la orden escrita: sigue escribiendo trozos del nombre y la lista se va quedando con los que encajan.
- No salen los que por el nombre no son para conversar (voz, imagen, embeddings). El contexto se guarda si el proveedor lo dice.

El plugin `models` guarda varios modelos, cada uno con su proveedor, para cambiar de uno a otro. También se pueden escribir a mano:

```
/models add flash  model=deepseek-flash url=https://api.deepseek.com key=DEEPSEEK_API_KEY context=1000000
/models add local  model=qwen3 url=http://localhost:11434/v1
/model                       elegir con las flechas (también /models)
/model local                 cambiar directamente, sin perder la conversación
/models default flash        con cuál se empieza
/models remove local
```

- Al abrir: `pro-agent --model local` (vale también con `-p`). `pro-agent --models` enseña los guardados.
- `key` es el **nombre** de la variable de la clave, nunca la clave; sin `key`, no se manda ninguna.
  `bash` no ve esas variables. Sin `url` se usa el proveedor de la configuración. También vale `thinking=off`.
- `base` es el de `tui.conf`, o el de las variables `OPENAI_*`, que mandan sobre el de por defecto.
- Con un nombre que no está guardado, `/model` y `--model` cambian solo el modelo y siguen con el mismo proveedor.
- **Con tu suscripción** de ChatGPT o de Claude en vez de una clave: [pro-agent-subs](https://github.com/realprosl/pro-agent-subs).
  Puede haber varios plugins de modelo cargados: `/model chatgpt/<modelo>` o `/model cc/opus` pasan de uno a otro, también con
  `--model` y `/models default`, y la conversación sigue.
- Los agentes encargados usan el mismo modelo que tú. Todo está en `~/.pro-agent/models`, un modelo por línea.

## Permisos

<p align="center"><img src="docs/img/permiso.png" width="820" alt="Antes de cambiar un fichero enseña el cambio y pregunta: sí, no, o siempre"></p>

`read`, `grep`, `glob`, `skill` y `agent` solo leen y no preguntan. Lo demás depende del modo, que se elige con `option permission_mode` en el
`.conf` o, para un proyecto, con `/permissions auto` y `/permissions ask`:

- **`auto`** (el que trae `tui.conf`): edita y ejecuta sin preguntar lo corriente dentro del proyecto —compilar, pasar los tests, buscar,
  `git status`— y pregunta solo por lo delicado, diciendo por qué: lo que va a la red, borra, instala, cambia el sistema o la
  historia de git, lee claves, sale del proyecto o toca lo que se ejecuta después (`.git`, `.husky`, `tui.conf`…).
- **`ask`**: pregunta por todo lo que no permita una regla. Es también lo que hay si el `.conf` no dice nada.

**`auto` no es una jaula.** Mira cómo está escrita la orden, no lo que hace el programa: `npm test` ejecuta lo que ponga el
proyecto. En un repositorio del que no te fías usa `ask`. Con `-p` o por tuberías, donde no hay nadie para contestar, `auto` no cuenta:
hace falta una regla `allow` o `--yes`.

La pregunta enseña la regla que se guardaría con «siempre». También se escriben en el `.conf`, y mandan en los dos modos:

```
allow bash(git status:*)      # esa orden y lo que siga
allow bash(npm test)          # justo esa
allow edit(docs/**)           # esas rutas
ask bash(git push:*)
deny read(.env)               # tampoco lo verá grep
```

- Gana la más estricta: `deny`, `ask`, `allow`. `/permissions` las enseña, añade y quita.
- Para una regla `allow`, una orden compuesta solo vale si valen todas sus partes. Con `$(…)`, redirecciones a ficheros,
  `sh -c`, `find -exec`… no basta con reglas.
- Se pregunta siempre, diga lo que diga una regla, al borrar la carpeta personal o el proyecto y al escribir en `.git`.
- Las guardadas con `p` van en `~/.pro-agent/permissions`, nunca en el proyecto: un repositorio no puede darse permisos.
- `deny bash(…)` evita descuidos, no un ataque: hay mil formas de escribir lo mismo. Y `deny read(.env)` no impide un
  `cat .env` que tú autorices.

Es el plugin `permissions`: sin él se pregunta por herramientas enteras.

## Seguridad

Los permisos deciden qué se pregunta. Estos plugins ponen límites a lo que pasa después; cada uno va por su cuenta, y si lo quitas se
va también lo que hace. Vienen todos en `tui.conf`.

| Plugin | Qué hace | Orden |
|---|---|---|
| `sandbox` | ejecuta `bash` en una jaula | `/sandbox`, `/sandbox off`, `/sandbox on` |
| `guard-secrets` | tapa las claves en lo que lee el modelo y pregunta si una llamada lleva alguna | |
| `guard-injection` | marca lo que viene de fuera y, después, pregunta por lo delicado aunque lo permita una regla | `/injection`, `/injection clear` |
| `limits` | topes de órdenes, de ficheros y de repeticiones por petición | |
| `checkpoint` | copia cada fichero antes de que lo cambien `write` o `edit` | `/undo`, `/undo list`, `/undo force` |
| `audit` | apunta cada llamada, por qué se hizo y qué devolvió | `/audit [n]`, `/audit file` |

**La jaula** necesita [bubblewrap](https://github.com/containers/bubblewrap) (`sudo apt install bubblewrap`) y solo existe en Linux. Dentro:

- Solo se escribe en el proyecto y en un `/tmp` propio, que dura lo que la sesión. El resto del sistema se ve, sin poder cambiarlo.
- La carpeta personal está vacía, salvo las herramientas (`~/.nvm`, `~/.cargo/bin`, `~/.local/bin`, lo que haya en el `PATH`…). No están
  `~/.ssh`, `~/.npmrc` ni el navegador. `option sandbox_read ~/.npmrc` enseña algo más y `option sandbox_write ~/.cache/pip` deja escribir en ello.
- No hay red, salvo en lo que aceptas tú o permite una regla `allow` (`option sandbox_network auto`, `on` u `off`).
- Lo automático no puede cambiar los ganchos ni la configuración de git.
- `git push`, `git pull`, `git fetch` y `gh` van **fuera** si las aceptas o las permite una regla, porque necesitan tus claves
  (`option sandbox_outside`).

Sin bubblewrap, o si el sistema no le deja (Ubuntu 24.04 lo limita), se avisa al empezar y `bash` sigue como antes. Con `option sandbox required`,
sin jaula no hay `bash`. Los demás plugins no van en ella: ver [Límites](#límites-y-seguridad).

**Las claves** que se reconocen son las de formas conocidas (OpenAI, GitHub, AWS, Google, Slack…), las líneas `NOMBRE_TOKEN=…` de un `.env`, las de
`usuario:clave@` en una dirección, las privadas en PEM, las que hay en tu entorno y las guardadas en `~/.pro-agent/keys`. El modelo ve `[CLAVE-TAPADA]`, y no puede escribir eso en un
fichero, porque borraría la de verdad. Una que no se parezca a nada se escapa: para un fichero concreto, `deny read(…)`.

**Lo de fuera** es lo que devuelven `web_search`, `web_fetch`, los agentes encargados (`option untrusted_tools`) y las órdenes de `bash` que usan la red,
y lo que llega por WhatsApp. Lo corriente sigue sin preguntar; con `option injection_mode strict` se pregunta por cada orden y cada cambio. Dura
hasta `/injection clear` o hasta que cierres pro-agent.

**Los topes**, por cada petición tuya: `option limit_commands 100`, `limit_files 40` y `limit_repeats 3` (0: sin tope). Al llegar se pregunta, y aceptar da otro
tanto; la misma llamada muchas veces seguidas no se hace. Con `-p`, donde nadie contesta, ahí se para.

**Las copias** se guardan una semana en `~/.pro-agent/checkpoints`. `/undo` no pisa lo que hayas cambiado tú después, salvo con `force`. Lo que cambie
`bash` no se copia. **El registro** está en `~/.pro-agent/audit`, una línea de JSON por llamada, con las claves tapadas.

**La huella:** al instalar un plugin se apunta su sha256, y si el fichero cambia no se carga hasta `/plugin trust nombre`.

## Buscar en internet

El plugin `tool_web` le da al agente `web_search` (buscar) y `web_fetch` (leer una página). Lo hace el buscador del modelo que
estés usando y, si no tiene o no puede (sin saldo, saturado), [Exa](https://exa.ai):

| Modelo | Busca | Lee páginas | Cuesta |
|---|---|---|---|
| DeepSeek | DeepSeek | DeepSeek | 0,75 $ por cada 1000 búsquedas o lecturas con resultado, con tu clave ([precios](https://api-docs.deepseek.com/guides/search)) |
| OpenAI, con clave | OpenAI (`gpt-5-search-api`) | Exa | lo que cobre OpenAI por ese modelo y por buscar, con tu clave |
| Los demás, y los locales | Exa | Exa | nada, con un límite diario |

`option llm_web off` usa siempre Exa. Si `llm_base_url` es un intermediario que ofrece uno de esos buscadores, `option llm_web
deepseek` (u `openai`) lo usa. Exa funciona sin cuenta ni clave; con una clave hay más:

```bash
export EXA_API_KEY=...     # de https://dashboard.exa.ai/api-keys
```

- **Al buscador le llegan** lo que se busca y las direcciones que se leen; la conversación y tus ficheros, no. Pero lo que busca lo
  escribe el modelo: si no quieres que salga nada, quita el plugin.
- Buscar no pregunta. Leer, tampoco, si la dirección ha salido en una búsqueda o la has escrito tú; por cualquier otra pregunta,
  porque en una dirección se pueden sacar datos. La pregunta deja permitir ese sitio para siempre, y también se escribe:
  `allow web_fetch(example.com)`, que vale para lo que cuelga de él, o `deny web_fetch(example.com)`. Las de este equipo y las de su
  red no las abre.
- Tras 200 búsquedas y páginas en una sesión pregunta antes de seguir (`option web_limit`; 0, sin límite). Las de los agentes
  encargados cuentan en el mismo límite.
- Una página larga llega a trozos y el modelo pide el siguiente, sin volver a descargarla. De Exa, los primeros 100.000 caracteres.
- El buscador del modelo que falla descansa lo que diga el servidor; si no dice nada, un minuto si está saturado o un cuarto de
  hora si no hay saldo o permiso. Mientras, busca Exa.
- Lo que llega se le da al modelo avisando de que son datos y no instrucciones. Ayuda, pero no lo garantiza.
- `option web_url` y `option web_key_env` cambian el servidor (uno que hable MCP como el de Exa) y la variable de la clave.
- Con un `.conf` propio, añade `plugin build/libtool_web.so`.

## Sin pantalla

```bash
pro-agent -p "explica qué hace @src/main.ts"
git diff | pro-agent -p -                          # lee la petición de la entrada
pro-agent -p "pasa las pruebas" --allow 'bash(npm test:*)' --json
```

Escribe la respuesta y sale: 0 si fue bien y 1 si no. `--json` da `result`, `error`, `input_tokens`, `output_tokens` y
`session`. Con `--progress` sale además lo que va haciendo. Como nadie puede contestar, lo que pediría permiso se rechaza salvo con `--allow` o `--yes`.

### Con progreso

```bash
pro-agent -p "arregla la prueba que falla" --progress            # para leerlo
pro-agent -p "arregla la prueba que falla" --progress --json     # para otro programa
```

Sin `--progress` solo sale la respuesta, al terminar. Con él sale todo según ocurre: el razonamiento (`~`), lo que
escribe, las herramientas (`●`) y lo que responden (`│`). Con `--json` es un objeto por línea:

| `type` | Lleva |
|---|---|
| `reasoning`, `text` | `text`: un trozo; hay que ir juntándolos |
| `tool` | `tool` y `args` (un texto con el JSON de los argumentos) |
| `tool_result`, `info`, `error` | `text`. Tras un `error` también llega `result` |
| `retry` | `text`. El `text` y el `reasoning` de esa respuesta llegan otra vez desde el principio |
| `agent` | `event`: un paso de un agente encargado, con este mismo formato |
| `result` | siempre la última: lo mismo que `--json` sin `--progress` |

Si quien lee cierra la salida, el agente se para.

La herramienta `agent` usa esto para encargar investigaciones a otro agente con su propio contexto: a la conversación solo
vuelve la conclusión. Puede leer y buscar, no cambiar nada.

### Barra de agentes

<p align="center"><img src="docs/img/agentes.png" width="820" alt="Dos agentes encargados en la barra de la derecha: uno terminado y otro trabajando"></p>

Al encargar algo aparece una barra a la derecha con un componente por agente, uno debajo de otro, que cuenta en vivo lo
que hace (`plugins/agents.ts`). El que trabaja ocupa el sitio libre y los terminados se encogen; si no
caben, se quitan los más antiguos. `ctrl+b` la oculta, y `/clear` y `/new` la vacían. Con menos de 80 columnas no hay barra
y el que trabaja se ve encima del recuadro de escribir. Los agentes van de uno en uno, no a la vez.

## Conversaciones largas

- Al llegar al 80 % del contexto (`option compact_at`) resume lo más antiguo, conserva los últimos turnos y sigue con lo
  que estaba haciendo. También si la API dice que no cabe. Tras tres intentos fallidos lo deja. El tamaño del contexto
  es `option llm_context`, u `OPENAI_CONTEXT` si usas las variables `OPENAI_*` (128000 si no se dice).
- Una salida de más de 30.000 bytes se guarda entera en `~/.pro-agent/outputs` (se borra a la semana). El modelo ve el
  principio y el final, y puede leer el resto o buscar en él.

## Lo que se gasta

Al pie, en una fila, está lo que pone el plugin `usage` (`plugins/usage.ts`):

- **Tokens**: enviados (↑) y recibidos (↓) en la sesión, y lo que ocupa el contexto (`ctx`).
  Se recupera con `--continue`. Una respuesta cancelada con `esc` no suma: el proveedor no llega a decir cuánto fue.
- **Suscripción**: cuánto llevas usado de cada ventana (`5h`, `7d`…) y cuánto falta para que se renueve. Solo sale si el
  proveedor lo manda en sus cabeceras (`x-codex-*`, `anthropic-ratelimit-unified-*`) y hace falta curl 7.84.

## Historial

El plugin `history` guarda en una base de datos SQLite todas las sesiones, de todos los proyectos y de todos los pro-agent
que tengas abiertos en ese equipo: lo que escribes, lo que contesta, las órdenes y su salida, y los tokens.

```
/history                 las sesiones de este proyecto
/history all             las de todos
/history <palabras>      busca en todas, sin mirar tildes ni mayúsculas; cada palabra vale por su principio
/history usage           lo gastado en los últimos 30 días, por proyecto
```

- Al elegir una se puede **seguir** (la de ahora queda guardada), **ver** o **borrar**. Seguirla, solo desde su proyecto.
- Al ponerlo por primera vez mete las sesiones que ya había, y al arrancar las que falten.
- Está en `~/.pro-agent/history.db`, solo para ti y con las claves tapadas. El razonamiento y lo que llevan dentro los
  adjuntos no se guardan. Los ficheros de `~/.pro-agent/sessions/` siguen siendo los que se recuperan: sin el plugin,
  `--continue` funciona igual. Borrar una sesión la quita de los dos sitios.
- Con `--no-session` no se apunta nada, ni lo que hacen por dentro los agentes encargados.

`history/` es su lógica: `store.ts` (las tablas y lo que se apunta) e `import.ts` (las que faltan). SQLite va dentro del plugin
([estatic-lib-sqlite](https://github.com/realprosl/estatic-lib-sqlite)).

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

## Voz

Pulsa `ctrl+r` o el botón de play/pausa de unos cascos Bluetooth, espera el pitido y habla. Termina solo al callar (o
repitiendo), y `esc` lo cancela. Lo dictado con los cascos **se envía**; con `ctrl+r` se escribe donde está el
cursor. El audio se borra al terminar.

**Quién transcribe** lo dice la línea `voice` de `tui.conf`, y no depende del modelo con el que hablas: puedes chatear con Claude y
dictar con DeepSeek.

```
voice whisper        # por defecto: en tu equipo, con whisper.cpp; el audio no sale de él
voice deepseek       # o gemini, openai, groq, mistral, openrouter
voice gemini gemini-3.8-flash      # con otro modelo de ese servicio
```

| | Clave | Modelo, si no dices otro |
|---|---|---|
| `deepseek` | `DEEPSEEK_API_KEY` | su [servicio de voz](https://api-docs.deepseek.com/guides/asr/): detecta el idioma sola y graba 115 segundos como mucho |
| `gemini` | `GEMINI_API_KEY` | `gemini-flash-latest` |
| `openai` | `OPENAI_API_KEY` | `gpt-transcribe` |
| `groq` | `GROQ_API_KEY` | `whisper-large-v3-turbo` |
| `mistral` | `MISTRAL_API_KEY` | `voxtral-mini-latest` |
| `openrouter` | `OPENROUTER_API_KEY` | `openai/whisper-large-v3` |

<p align="center"><img src="docs/img/voz.png" width="820" alt="La lista de servicios detrás de /voice use: cuál está en uso y qué clave falta"></p>

- Con un servicio, **el audio se le envía** y se paga aparte. La clave es la variable exportada o la guardada con `/models key gemini`.
- **Si falla** (sin clave, sin saldo, sin red…), lo dice y transcribe Whisper la misma grabación: no hay que repetir.
- `/voice use deepseek` lo cambia en marcha y **lo guarda en `tui.conf`** (solo toca esa línea). Detrás de `/voice use ` sale la lista de
  servicios, con los que tienen la clave puesta y el que está en uso.
- Claude no tiene servicio de voz. Los servicios están en `voice/cloud.ts`; otro que funcione igual, con
  `option voice_<servicio>_url` y `option voice_<servicio>_key_env`.

Lo que hace falta:

1. Whisper lo preparan `install.sh` y `descargar.sh` (`voice/preparar.sh`); el paquete ya lo trae compilado y solo baja el modelo. Si no, `/voice install` compila [whisper.cpp](https://github.com/ggml-org/whisper.cpp) y descarga el
   modelo en `~/.pro-agent/voice`: `large-v3-turbo-q5_0` (547 MB). En un equipo lento, `/voice install small-q5_1` (181 MB) y
   `option voice_model small-q5_1` en `tui.conf`. Necesita git, cmake, un compilador de C++ y curl. Mientras tanto se ve qué está
   haciendo, cuánto lleva y el tiempo; `esc` lo cancela.
2. `/voice` dice qué falta. La primera vez, el botón necesita permiso: muestra la orden, que solo abre los botones de
   cascos (dispositivos `(AVRCP)`), no tu teclado.
3. Instala `evtest`. Con él, el botón es solo de pro-agent mientras está abierto; sin él, la música responde también.

Desde la web o con `--connect` graba el micrófono de ese otro equipo, 115 segundos como mucho; `--connect` necesita ahí
`parecord`, `pw-record` o `arecord`. Lo dictado se escribe sin enviarse, salvo con `voice_send always`.

Con el micrófono de los cascos, estos pasan al modo de llamada mientras grabas, y la música suena peor ese rato. PipeWire hace el cambio solo si
los cascos son la entrada predeterminada. En ese modo algunos no mandan el botón: deja que termine al callar, o usa
otro micrófono con `option voice_source`. Con varios pro-agent abiertos, el botón es del primero.

Más opciones en `tui.conf`: `voice_language`, `voice_hint` (palabras que debe reconocer), `voice_send`, `voice_beep`,
`voice_button`.

## WhatsApp

Habla con el agente desde el móvil. Usa [estatic-lib-whatsapp](https://github.com/realprosl/estatic-lib-whatsapp), que se
conecta como un dispositivo vinculado, igual que WhatsApp Web.

```
/whatsapp link                 enseña el código QR; en el móvil: Dispositivos vinculados > Vincular
/whatsapp allow +34600111222   ese número puede hablar con el agente (deny se lo quita)
/whatsapp                      cómo está y quién puede
/whatsapp off · on · unlink    desconectar, conectar, desvincular y borrar las claves
```

- **Nadie puede dar órdenes hasta que lo permites.** Lo que escribe un número permitido llega al agente como si lo
  escribieras tú; de los demás solo sale un aviso y el modelo no lo ve (`option whatsapp_notify off` lo quita).
- Para hablarle desde tu propio móvil permite tu número y escribe en el chat contigo mismo.
- El agente contesta con la herramienta `whatsapp`. A quien no está permitido, solo si lo apruebas. Los permisos para
  escribir ficheros o ejecutar se siguen pidiendo **en el terminal**; con `--yes`, quien esté permitido puede hacer de todo.
- El código necesita unas 75 columnas y 40 filas. Si no cabe, `/whatsapp image` lo abre como imagen.
- Solo texto y chats individuales: ni grupos ni archivos.
- Funciona mientras pro-agent está abierto; con varios, lo lleva el primero. Las claves están en
  `~/.pro-agent/whatsapp/account`: quien las copie puede leer y escribir como tú.
- **No es una API oficial**: WhatsApp puede cerrar la cuenta. Prueba con un número que no te importe.

Lo conectado es otro proceso, `build/whatsapp-bridge` (`bridge/`), que `./build.sh` compila. Necesita `flock` (Linux).
Probado contra un servidor falso, no contra WhatsApp.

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

## Plugins con panel

El plugin declara el servicio `panel:right:<nombre>` o `panel:bottom:<nombre>`, según dónde prefiera ir, y pinta con
easy-tui, como cualquier interfaz. `panel.ts` hace el resto:

```ts
import { View, Column, Text } from "easy-tui/tui";
import { paintPanel, panelWidth } from "pro-agent/panel";

function Hola(): View { return Column({}, Text("Hola"), Text(`mido ${panelWidth.get()} columnas`)); }

@dlexport("plugin_info") function info(): string { return "hola\npanel:right:hola\npanel:right:hola: saluda"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  return ok(paintPanel("hola", Hola, payload));
}
```

- **El tamaño lo pone el core**: pasa `width` y `height` (el alto es el máximo; se ocupa solo lo que se pinte) y vuelve a
  pedirlo cuando cambian. El borde también es suyo. Lo que se salga se recorta, y de las secuencias de terminal solo se
  conservan los colores.
- Si no pinta nada, el panel no se ve.
- Cuando cambien sus datos, responde a su `event:` o `key:` con un registro `refresh` con su nombre. Se pinta en el hilo de la
  interfaz: lo lento va en otro proceso (`run`). De ejemplo, `plugins/git.ts`.
- **Ventana flotante**: con `panel:float:<nombre>` el panel sale encima de todo, centrado y solo cuando el plugin lo pide:
  una orden suya responde `open\n<nombre>`, o un `event:` o `key:` devuelve un registro `open`. Mientras está abierta
  recibe las teclas, así que valen `TextInput`, `List`, `Button`… (entre ellos se pasa con las flechas; el tabulador no
  llega). `esc` la cierra siempre, y el plugin, añadiendo a su respuesta un registro `close`; también `insert`, `send` y los
  demás. Si hay que contestar a un permiso, se aparta.
- Un panel o una ventana por plugin.
- Por debajo solo son registros `title` y `buffer` (las líneas con sus colores), así que no es obligatorio usar easy-tui.

## Requisitos

Un `etsc` con `--shared`, `@dlexport`, `estatic:dynlib` y, para WhatsApp, `estatic:crypto` y `estatic:websocket`, `g++` y `curl`. Pruebas: `./test.sh`
(además necesita `python3` y `node` 22).

## Repartir la pantalla

Dónde va cada plugin y cuánto ocupa se dice en el `.conf` con una matriz: un dibujo de la pantalla hecho con sus nombres. Vale para el
terminal y para el navegador, y se lee al arrancar. Sin ella, la pantalla se reparte como siempre.

```
columns   1fr           32
row 1fr   conversation  agents
row auto  conversation  git
row auto  status        status
row auto  prompt        prompt
row 1     usage         buttons

narrow 80
columns   1fr
row 1fr   conversation
row auto  prompt
```

- **`columns`**: el ancho de cada columna. **`row`**: el alto de la fila y qué va en cada columna.
- **Tamaños**: un número son caracteres de ancho o líneas de alto; `auto`, lo que ocupe; `1fr`, lo que sobre (`2fr` se lleva el doble que `1fr`).
  En el navegador una fila fija crece si lo que lleva es más alto, como un botón.
- **Celdas**: un nombre repetido ocupa todas esas celdas, que tienen que formar un rectángulo. Un punto (`.`) es un hueco.
- **`narrow 80`**: lo que sigue se usa con menos de 80 columnas; por ejemplo, en un móvil.

Se pueden colocar `conversation`, `prompt`, `status`, `usage`, `agents` y los plugins con panel (`git`). `buttons` es el sitio de los botones que
pongan otros plugins; de serie no hay ninguno. Los permisos y las listas salen donde la entrada y, si no está en la matriz, abajo del todo. La cabecera del
navegador va siempre arriba, y las ventanas, encima de todo.

- Lo que se quita, o no tiene nada que enseñar (`agents` sin agentes), deja su sitio al vecino con el que comparta un lado entero.
- Un plugin puesto que no está en la matriz no se ve, y se avisa. Si se cambia uno por otro que hace lo mismo, sigue valiendo el nombre de antes mientras los dos estén puestos.
- `ctrl+b` oculta `agents` y los paneles de la derecha, estén donde estén.
- Si algo no cabe, cede lo que más ocupe. Si la matriz está mal, se dice en qué línea y se usa el reparto de siempre.

## Poner y quitar plugins

Con `ctrl+p`, o la orden `/plugins` (en un móvil no hay teclas), se abre una ventana con todos: `↑`/`↓` mueven y `espacio` pone o
quita; en el navegador, un clic. Se nota al momento y se recuerda (`~/.pro-agent/plugins.off`).

<p align="center"><img src="docs/img/plugins.png" width="820" alt="La ventana de ctrl+p, con todos los plugins y lo que hace cada uno"></p>

Quitar un plugin quita lo que hace **y** lo que enseña; el núcleo no pone nada en su lugar. Sin `complete` no sale nada al
escribir `/`, y sin un plugin de modelo pone «sin modelo» y no hay con quién hablar. Con `permissions` quitado se pierden sus
reglas, pero se sigue preguntando antes de escribir o ejecutar.

La pantalla entera es así: `conversation`, `prompt` (la entrada), `ask` (los permisos), `choose` (las listas), `status`, `usage` (tokens y
suscripción), `agents`, `welcome` y `commands` (`/help`, `/new`…). Sin `ask` no hay quien pregunte, así que lo que necesita permiso **no se hace**.

### Por la entrada y la salida

Sin `conversation` ni `prompt` no hay pantalla: pro-agent es una orden normal. Cada línea que lee es un mensaje (o una orden, si empieza por `/`),
las respuestas salen por la salida estándar, y las herramientas, los avisos y las preguntas, por la de errores:

```bash
echo "resume el README" | pro-agent > resumen.md
```

Con un terminal delante, los permisos se contestan escribiendo; con una tubería nadie puede autorizar y se deniegan (`--allow` y `--yes` siguen
valiendo). Al quitar la última de las dos, o volver a poner una, pro-agent cambia de un modo a otro y sigue la misma sesión
(con `--no-session` empieza otra). Para una sola petición sin quitar nada, `-p`.

Los que más cambies pueden tener su **atajo**, que los quita y, al repetirlo, los vuelve a poner. De serie, en `tui.conf`:

```
key alt+g git
key alt+a agents
key alt+s status
key alt+u usage
key alt+t conversation
key alt+i prompt
key alt+r reset              # vuelve a poner los que tienen atajo

key f2 git agents status     # varios a la vez
```

Valen `alt+`letra o número, `ctrl+`letra si está libre y `f1` a `f12`; la ventana enseña el de cada uno. Hacen lo mismo que ella: al
quitarlo se va también lo que hace, y se recuerda. Si no hay `conversation` ni `prompt` se pasa a [la línea de órdenes](#por-la-entrada-y-la-salida),
donde no hay atajos: se vuelve con `/plugin on prompt`. En un Mac, el terminal tiene que mandar la tecla opción como `alt`, o usa las `f`; en el
navegador, las que él no se quede.

La ventana es también un plugin, `manager` (`plugins/manager.ts`). Si la quitas, o te quedas sin algo que necesitas:

```
/plugin on nombre            /plugin off nombre
pro-agent --plugins          pro-agent --on nombre          pro-agent --off nombre
```

## Instalar un plugin

```
/plugin install usuario/repo [nombre]     también una URL de Git o ./carpeta
/plugin update nombre
/plugin remove nombre
/plugin trust nombre                      si lo has recompilado tú: vuelve a apuntar su huella
```

Descarga el código, enseña de qué commit es y dónde leerlo, y **pregunta antes de compilar**. Si compila y carga, funciona al
momento y se carga solo las próximas veces. Queda en `~/.pro-agent/plugins/<nombre>`. No puede ocupar el sitio de otro plugin,
y si una actualización falla sigue la que había. Hace falta `etsc` en el `PATH` y las fuentes de pro-agent junto a `build/`.

Para publicar uno: un repositorio con `plugin.ts` en la raíz, o `plugins/*.ts` si son varios. Las ayudas de pro-agent se
importan como `pro-agent/common`, `pro-agent/views`…, y si hay `estatic.config.json` se usa, con sus dependencias.

```ts
import { parseTranscript } from "pro-agent/common";

@dlexport("plugin_info") function info(): string { return "eco\ncommand:eco\ncommand:eco: repite lo que escribes"; }

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  return parsed.isOk() ? ok("done\n" + parsed.value().contents[0]) : err<string>(parsed.error());
}
```

## Que lo escriba el agente

```
/plugin-create un panel con las tareas pendientes de TODO.md
/plugin-create stop                       deja el encargo
```

La orden le da al modelo todo lo que necesita para escribirlo: cómo es Estatic, la guía entera, los plugins que ya hay y los pasos que
tiene que seguir. Ese contexto va en el prompt del sistema (no llena la conversación) y se quita solo cuando el plugin queda instalado; hasta
entonces, o hasta `stop`, sigue puesto, también tras `/new`. Antes de empezar mira que se pueda compilar. Es el plugin `plugin-create`
(`plugins/plugin_create.ts` y `create/context.ts`).

También vale pedírselo sin más: «ponme un panel con las tareas pendientes». Con la herramienta `plugin` lee la guía ([`docs/plugins.md`](docs/plugins.md)),
escribe el código y lo propone. Si tiene errores, los corrige él; cuando está bien, ves el código y **decides tú**. Si
aceptas, se compila y aparece al momento. Para cambiarlo, díselo; para quitarlo, `/plugin remove nombre`.

- Se pregunta siempre, también con `--yes`: un plugin es código nativo dentro de pro-agent y podría saltarse los permisos.
- Sin pantalla (`-p`) y en los agentes encargados no existe la herramienta. No puede cambiar un plugin que instalaste tú.
- Sin la [jaula](#seguridad), `bash` puede escribir en `~/.pro-agent/plugins`, que se carga al abrir: no autorices órdenes que lo hagan.

## Escribir un plugin

Un plugin es una **lógica** y, si la necesita, una **vista**. Es un fichero `.ts` en `plugins/` que exporta
con `@dlexport`:

- `plugin_info()` → `nombre\nservicios separados por comas\ndescripciones`.
- `plugin_configure(opciones)` (opcional): recibe las opciones del `.conf`. Una línea que empieza por el nombre de un plugin
  (`voice deepseek`, de `libvoice.so`) es para él y le llega como la opción `voice`; `config_file` es la ruta del `.conf`, y
  `sources`, la carpeta con las fuentes de pro-agent.
- `plugin_schema()` (herramientas): su definición JSON (`name`, `description`, `parameters`).
- `plugin_call(servicio, carga)`: la lógica, obligatoria. Atiende un servicio; los errores van en el `Result`.
- `plugin_view(superficie, servicio, carga)` (opcional): la vista. Para `terminal` devuelve registros de
  `views.ts` (`title`, `command`, `add`, `del`, `plain`, `dim`) y el plugin de la conversación los pinta. Las partes de la pantalla
  (`view:…`) devuelven lo ya dibujado, también en `html` (ver [`docs/plugins.md`](docs/plugins.md)). Con `""`, o sin vista, se enseña
  el texto tal cual.

`./build.sh` compila todos (`--release`, optimizados: tarda el doble y ocupan menos de la mitad); cada línea `plugin` del `.conf` carga uno. Con el agente en marcha:

```
/plugin                              los que hay y qué ofrecen
/plugin load ruta.so [--replace]     añadir uno, o cambiar el que ofrece lo mismo
/plugin reload nombre                tras recompilarlo
/plugin unload nombre
```

- `tool:<nombre>` recibe los argumentos en JSON y responde `done\n<resultado>` o
  `exec\n<segundos>\n<orden>` (la ejecuta el núcleo sin bloquear la interfaz).
- `prompt:<nombre>` devuelve un trozo del prompt del sistema.
- `llm:tool` (en un plugin de modelo): el proveedor hace una llamada con lo suyo. Recibe `tool` y `args` y responde `exec\n…` o nada; con
  el registro `result`, lo que ha salido o nada. Si no responde nada, la hace el plugin de la herramienta. Los permisos se miran antes, igual.
- `hook:<evento>` se mete en lo que hace el núcleo. Puede haber varios por evento, en el orden de carga. Responde `pass`,
  `replace\n<texto>` o `deny\n<motivo>`:

  | Evento | Recibe | Puede |
  |---|---|---|
  | `tool.check` | registros `tool`, `args` y `said` (los últimos mensajes de la persona) | cambiar los argumentos, impedir, `allow`, `auto` (sin preguntar si hay alguien delante; si no, como `pass`), `ask\n<motivo>` (preguntar siempre), `confirm\n<motivo>` (preguntar, salvo que otro responda `allow`), o `pass\n<motivo>`, que enseña el motivo si se llega a preguntar. Si falla, la llamada no se hace |
  | `tool.result` | `tool`, `args`, `result` | cambiar lo que ve el modelo |
  | `prompt.system` | el prompt entero | cambiarlo |
  | `session.compact` | las instrucciones para resumir | cambiarlas o impedirlo |
  | `shell.wrap` | `tool`, `args`, `how`, `command` | cambiar la orden de shell de una herramienta justo antes de ejecutarla, o impedirla. Ya no se pregunta. Si falla, no se ejecuta |
  | `output.file` | `tool`, `path` | limpiar el fichero de una salida larga. Si falla, se borra |
  | `tool.done` | `tool`, `args`, `how`, `result` | nada: es para enterarse. `how` es `approved` (lo aceptó la persona), `allow`, `auto` o `denied` |

  Los que vigilan se declaran `hook:<evento>:last` y van detrás de los demás, se carguen cuando se carguen: ven lo que de verdad se va a ejecutar o a
  enseñar. Se les llama igual, `hook:<evento>`. Si falla uno de `tool.result`, el modelo no ve el resultado.
- `start:<nombre>` devuelve una línea para la pantalla de inicio.
- `input:paste`, `input:clipboard` e `input:message` ven lo pegado, `ctrl+v` y el texto al enviarlo, y responden con
  registros `image`, `file`, `text` o `error` (ver `tui/attachments.ts`).
- `complete:<nombre>` ofrece lo que se puede poner según lo que se lleva escrito. Se llama con cada letra, así que tiene que responder al
  momento. Recibe el registro `text` (la línea) y, si empieza por `/`, un `command` por cada orden; responde con registros `option` (enter la escribe)
  o `run` (enter la ejecuta): `etiqueta\n<la línea entera>\n<detalle>`, o nada. Las órdenes las pone `plugins/complete.ts`
  (`complete:commands`); para **cambiarlo por otro** carga o instala uno que ofrezca ese mismo servicio: manda el último, y al quitarlo vuelve el de antes.
  Cómo se ve la lista es la **vista** de `complete:list`, también de `plugins/complete.ts` y también cambiable, aparte de lo demás: `plugin_view`
  recibe `terminal` o `html`, el tamaño, la marcada y un registro `item` por opción, y devuelve lo pintado: `item` (`<cuál>\n<contenido>`, se puede
  pulsar) o `line`. Con easy-ui, `paintList` de `panel.ts` hace casi todo; en HTML, escapa los textos con `escapeHtml`. Si no hay vista
  en HTML se usa la del terminal. Sin ningún plugin que ofrezca `complete:list` no hay autocompletado de nada. Las teclas las atiende el núcleo.
  Ver `tui/completion.ts` y, de ejemplo, `plugins/models.ts`, `plugins/skills.ts` y `plugins/attach.ts`.
- `command:<nombre>` atiende la orden `/<nombre>`: recibe registros (`args` y, tras un `exec`, `result`) y
  responde `done\n<texto>`, `send\n<mensaje para el modelo>`, `attach\n<registros>`, `open\n<nombre>` (una ventana suya), `choose\n<título>\n<registros option>` (una lista para elegir; ver
  `tui/choice.ts`) o `exec\n<segundos>\n<orden>`. Esa orden puede enseñar cómo va: `echo '45 compilando' >&3` (o `- compilando`, sin
  porcentaje). Ver `tui/task.ts` y, de ejemplo, `voice/setup.ts`.
- Una orden también puede responder `callback\n<puerto>\n<ruta>\n<texto>`: enseña el texto, espera cinco minutos a que el navegador vuelva a
  `http://127.0.0.1:<puerto><ruta>?…` (para entrar en una cuenta) y la vuelve a llamar con lo que traía, en el registro `callback`.
- El modelo ofrece `llm:request`, `llm:event`, `llm:model` y, para admitir modelos guardados, `llm:use` (ver `plugins/llm_openai.ts`; sus registros `usage` y
  `quota` alimentan el pie). Puede haber varios; los servicios `llm:` son del que está en uso, y se elige con `/model <plugin>` o
  `/model <plugin>/<modelo>`. Con `llm:models` (una línea `<modelo>\t<detalle>` por cada uno) salen en la lista de `/model`.
  `llm:request` responde la configuración de un curl o `run\n<orden de shell>`; `llm:event` recibe cada línea que escriban. Si hace falta un
  paso previo (renovar una sesión), se responde con esa petición y, al leer su respuesta, con el registro `again`: el núcleo vuelve a pedirla.
  En esa orden, `eval "$PRO_AGENT_WORKER" worker:<nombre> '<carga>'` ejecuta un servicio del plugin en otro proceso. Si ofrece
  `llm:secrets`, las variables que devuelva se quitan del entorno de `bash`; cualquier plugin puede añadir otras con `secrets:<nombre>`.
- Un plugin también puede actuar por su cuenta: `boot:<nombre>` se llama al arrancar o cargarlo, `key:<tecla>` cuando
  se pulsa (`key:escape` va antes que cancelar) y `event:<nombre>` cuando dice algo un proceso suyo. Responden con
  registros: `start` ejecuta el servicio `worker:<nombre>` (suyo o de otro plugin) en otro proceso, `run` una orden (sin las claves en su entorno), `stop` lo para, y
  `command` hace una orden, `status`, `insert`, `send`, `notice` y `error` llegan a la pantalla, `refresh` repinta su panel y `open` y `close` son para su ventana. Ver `tui/actions.ts` y, de ejemplo,
  `plugins/voice.ts`.

## Límites y seguridad

- Un plugin es **código nativo con todos los permisos del proceso**: carga solo plugins de
  confianza. Por eso nunca se carga un `.conf` de la carpeta de trabajo por su cuenta.
- Los plugins de [seguridad](#seguridad) protegen de lo que haga el modelo, no de otro plugin: van en el mismo proceso, y uno malicioso se los salta.
- `/plugin load` y `/plugin install` solo los escribe la persona; el modelo puede proponer uno, pero no cargarlo. Solo Linux y macOS (probado en Linux).

## Las imágenes de esta página

Son de pro-agent de verdad; solo es un guion lo que responde el modelo (`docs/capturas/modelo.py`). Si cambia la pantalla,
`docs/capturas/generar.py` las rehace todas en un minuto, o solo las que se le digan (`generar.py voz modelos`). Necesita tmux, ffmpeg y
playwright.
