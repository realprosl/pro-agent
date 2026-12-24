# Guía para escribir un plugin de pro-agent

Un plugin es **un solo fichero** `plugin.ts` escrito en Estatic (un TypeScript que compila a código nativo). Declara qué
servicios ofrece y pro-agent lo llama cuando hace falta uno. Todo lo que entra y sale es texto.

## Las funciones

| Función | Qué devuelve |
|---|---|
| `plugin_info()` | `nombre\nservicios separados por comas\ndescripción`. El nombre y los servicios no pueden chocar con los de otro plugin |
| `plugin_call(servicio, carga)` | la respuesta a ese servicio, en un `Result<string>` |
| `plugin_configure(opciones)` | opcional: `option(opciones, "clave", "por defecto")` lee las de `tui.conf`. Una línea `<nombre del plugin> <valor>` le llega como la opción de ese nombre, y `config_file` es la ruta del fichero |
| `plugin_schema()` | solo para herramientas: su definición en JSON, en una línea |
| `plugin_view(superficie, servicio, carga)` | opcional: cómo se enseña una herramienta o la respuesta de una orden |

## Los servicios

| Servicio | Cuándo se llama | Responde |
|---|---|---|
| `command:<nombre>` | el usuario escribe `/<nombre> …` | `done\n<texto>`, `send\n<mensaje para el modelo>`, `exec\n<segundos>\n<orden de shell>` (vuelve a llamar con el registro `result`), `open\n<ventana>`, `choose\n<título>\n<registros>` (una lista para elegir: registros `option` con `<nombre>\n<la orden entera>\n<detalle>`), `attach\n<registros>` (los de `input:`, abajo: se adjunta a lo que se escribe), `callback\n<puerto>\n<ruta>\n<texto>` (espera a que el navegador vuelva a esa ruta de `127.0.0.1`, o a que se pegue esa dirección; si la primera línea del texto es una dirección `https://`, se abre en el navegador de quien lo pide; vuelve a llamar con el registro `callback`) o `do\n<registros>` (`new`, `clear`, `compact`, `model`, `plugin`, `web`, `quit`, `resume` con el fichero de una sesión de este proyecto, `go` con una ruta del servidor o los de abajo) |
| `tool:<nombre>` | el modelo usa la herramienta; la carga son sus argumentos en JSON (`field(carga, "x")`) | `done\n<resultado>` o `exec\n<segundos>\n<orden>` |
| `panel:right:<nombre>` | pintar un panel en la barra derecha (`panel:bottom:` lo pone encima de la entrada) | `paintPanel(título, Componente, carga)` |
| `panel:float:<nombre>` | pintar una ventana flotante; solo se ve tras `open`, y recibe las teclas | lo mismo, más los registros que quieras |
| `boot:<nombre>` | al arrancar o cargarlo | registros |
| `event:<nombre>` | un proceso suyo escribe una línea (`line\n<texto>`) o acaba (`exit\n<errores>`) | registros |
| `complete:<nombre>` | con cada letra que se escribe; la carga lleva el registro `text` | registros `option` o `run` con `<etiqueta>\n<la línea entera>\n<detalle>` |
| `complete:list` | pintar la lista de lo que se ofrece. No es `plugin_call`: es su `plugin_view` | registros `item` (`<cuál>\n<lo pintado>`) y `line`; ver `paintList` en `panel.ts` |
| `api:<nombre>` | se pide `/api/<nombre>/…` con `--web`, `--serve` o `pro-agent-server`; la carga son registros `method`, `path`, `body`, `next`, `param` (`<nombre>\n<valor>`), `phase` y, si se pregunta algo, `question`, `tool`, `args`, `reason` y `rules`. En `api/reply.ts` hay ayudas | registros `status`, `body` (JSON), `media` y `next` (aún no está: se vuelve a llamar con él cada 50 ms), más los que quieras y `new`, `cancel` o `answer` (`<pregunta>\n<y, n, a o p>`) |
| `state:<nombre>` | cambia lo que hace el agente; la carga, `phase` y lo de arriba, y al quedar libre `finished`, `answer`, `failure` y `cancelled` | los mismos registros, sin la respuesta |
| `button:<nombre>` | un botón al pie (o donde diga `buttons` en la matriz), al que se llega con el tabulador. Con la carga vacía, lo que pone; con `press`, qué hace | el texto, o registros (`open` abre su ventana) |
| `plugins:<nombre>` | cada vez que se pone o se quita un plugin; la carga son registros `on` y `off` con `<nombre>\n<para qué sirve>` | nada |
| `hook:<evento>` | algo que hace el núcleo; con `:last`, detrás de los demás | `pass`, `replace\n<texto>` o `deny\n<motivo>`; ver «Los ganchos» |
| `prompt:<nombre>` | al montar el prompt del sistema: al arrancar, y tras una orden o al cambiar los plugins | un trozo de prompt, o nada |
| `start:<nombre>` | al arrancar | una línea para la pantalla de inicio |
| `secrets:<nombre>` | antes de cada orden de shell del agente | las variables de entorno que no debe ver, separadas por comas |
| `input:paste`, `input:clipboard`, `input:message` | lo pegado, `ctrl+v` y el texto al enviarlo | registros `image` (`<nombre>\n<mime>\n<ruta>`), `file` (`<nombre>\n<texto>`), `text` (va a la entrada) o `error` |
| `input:audio` | el botón del micrófono (registro `press`) y lo que graba la pantalla de otro equipo: `event` con `<listening, level, done o error>\n<texto>\n<WAV, que hay que borrar>`. `remote` dice si la pantalla puede grabar | registros; `listen` con `start`, `stop` o `cancel` le pide que grabe |
| `worker:<nombre>` | un registro `start` con `<nombre>\n<carga>`: se ejecuta en otro proceso, así que puede tardar | lo que escriba con `print` llega a `event:<nombre>` |
| `key:<tecla>` | se pulsa esa tecla, p. ej. `key:ctrl+g`; la carga lleva `remote` si es desde otro equipo | registros |

Si la orden de un `exec` de `command:` tarda, puede decir cómo va escribiendo líneas en el descriptor 3: `<porcentaje> <qué hace>`,
o `- <qué hace>` si no se sabe cuánto falta. Se ven, con el tiempo que lleva, mientras se ejecuta, y no salen en `result`:

```sh
echo '- descargando' >&3; curl -fsSLO "$url"
echo '50 descomprimiendo' >&3; tar xf datos.tar.gz
```

Los registros se hacen con `record(tipo, texto)` y se concatenan:

- `run` con `<nombre>\n<orden de shell>`: lanza un proceso en segundo plano; lo que escriba llega a `event:<nombre>`.
- `start` con `<nombre>\n<carga>`: lanza el servicio `worker:<nombre>` en otro proceso; lo que escriba, igual. `stop` con `<nombre>` para los dos.
- `refresh` con `<nombre>`: vuelve a pintar ese panel. `open` y `close`: su ventana.
- `command` con una orden (`/model local`): la hace, como si la escribiera la persona.
- `insert` (texto en la entrada), `send` (mensaje para el modelo), `status` (texto corto de estado), `notice`, `error`.
- `on` y `off` con `<nombre>`: pone o quita ese plugin.

## Los ganchos

Un plugin con `hook:<evento>` se mete en lo que hace el núcleo. Van en el orden de carga y cada uno ve lo que dejó el anterior. A
`plugin_call` siempre le llega `hook:<evento>`, aunque se declare con `:last`.

| Evento | Recibe | Puede |
|---|---|---|
| `tool.check` | registros `tool`, `args` (JSON) y `said` (lo último que ha escrito la persona), antes de ejecutar | `replace` cambia los argumentos y `deny` lo impide. También `allow` (sin preguntar), `auto` (sin preguntar si hay alguien delante), `confirm\n<motivo>` (preguntar, salvo que otro lo permita) y `ask\n<motivo>` (preguntar siempre). Si falla, no se ejecuta |
| `tool.result` | `tool`, `args`, `result` | cambiar lo que ve el modelo |
| `tool.done` | `tool`, `args`, `how`, `result`: ya ha acabado | nada, solo enterarse. `how`: `approved`, `allow`, `auto` o `denied` |
| `shell.wrap` | `tool`, `args`, `how`, `command` | cambiar la orden de shell justo antes de ejecutarla, o impedirla |
| `output.file` | `tool`, `path` | limpiar el fichero de una salida larga |
| `session.record` | `session` (el fichero), `role`, `content`: se acaba de guardar en la sesión | nada, solo enterarse |
| `prompt.system` | el prompt entero, sin registros | cambiarlo |
| `session.compact` | las instrucciones para resumir, sin registros | cambiarlas o impedirlo |

## Las partes de la pantalla

La pantalla la componen los plugins: cada parte es un servicio `view:`. El núcleo le da sitio y los datos; **si no hay plugin, esa parte
no se ve ni funciona**. Si hay varios para la misma, manda el último, y al quitarlo vuelve el de antes.

| Servicio | Qué es | De serie | Qué recibe, además de `width` |
|---|---|---|---|
| `view:message` | un mensaje de la conversación | `conversation` | `kind`, `text`, `view` (lo que enseña el plugin de esa herramienta), `expanded` |
| `view:input` | la entrada | `prompt` | `draft`, `above`, `attached`, `model`, `folder`, `focused` y el estado |
| `view:ask` | la pregunta de un permiso | `ask` | `id`, `tool`, `args`, `view`, `reason`, `rules`, `expanded`, `height` |
| `view:choice` | una lista para elegir | `choose` | `title`, `position`, `option` (`<nombre>\n<detalle>`), `height` |
| `view:status` | qué está haciendo | `status` | `phase`, `tool`, `activity`, `queue`, `retry`, `step`, `percent`, `elapsed`, `now`… |
| `view:footer` | el pie | `usage` | `spent`, `quota`, `minute`. Responde con `left` y `right` en vez de `line` |
| `view:agents` | los agentes encargados | `agents` | `agent` (`<estado>\n<herramientas>\n<título>\n<registro>`), `height`, `now` |
| `view:start`, `view:header` | lo primero que sale; la cabecera del navegador | `welcome` | `tool`, `command`, `start`; `folder` |

`plugin_view` recibe la superficie (`terminal` o `html`) y los datos como registros, y devuelve lo dibujado: `line`, `item` (`<cuál>\n<lo dibujado>`,
se puede pulsar) y `keys` (las teclas que quiere, separadas por espacios). En HTML también `button`, `row`, `box`, `field` y `files`. Con easy-ui,
`draw` y `Payload` de `piece.ts` hacen casi todo. Si no hay HTML se usa lo del terminal.

A su `plugin_call` le llegan esos mismos datos y lo que ha pasado: `key`, `press` (el número pulsado), `raw` (cualquier tecla, solo `view:input`) o
`send`. Responde con registros: `submit`, `draft`, `above`, `answer` (`<id>\n<y, n, a o p>`), `cancel`, `move`, `choose`… (ver `tui/pieces.ts`) o los de arriba.

Dónde va y cuánto mide lo decide el usuario con una matriz en su `.conf` (ver «Repartir la pantalla» en el README), así que usa siempre `width` y `height`.
Ahí se le llama por el nombre del plugin.

Se dibuja con cada trozo de respuesta y con cada tecla: si usa easy-ui, compílalo con `--release`.

## Reglas

- `plugin_call` se ejecuta en el hilo de la pantalla: nada lento. Lo lento o periódico va en un proceso con `run`.
- El tamaño del panel lo pone pro-agent: usa `panelWidth.get()` y `panelHeight.get()`. El borde y el título ya los pone él.
  Si el componente devuelve `Empty()`, el panel no se ve.
- Un panel **o** una ventana por plugin. Los datos, en señales a nivel de módulo.
- El componente se escribe anidando los hijos, y con `map` para las listas.

## Estatic: en qué se diferencia de TypeScript

- Tipos explícitos en variables, parámetros y resultados, también en las flechas: `(x: string): string => x.trim()`.
- No hay excepciones (`throw`, `try`). Lo que puede fallar devuelve `Result<T>`: `r.isOk()`, `r.value()`, `r.error()`; se
  crean con `ok(x)` y `err<T>("motivo")`.
- No hay `any`, `Object`, herencia ni `for…in`. Los objetos literales necesitan una `interface`. `Map` y arrays, sí.
- Los números son `number`; de texto a número, `parseInt` y `parseFloat` de `estatic:number`. De número a texto, una plantilla.
- `length`, `substring` y `charCodeAt` cuentan **bytes** UTF-8. Para medir o recortar en pantalla, `visibleWidth` y
  `truncate` de `easy-tui/lib/ansi`.
- Se importa de `estatic:…` (nunca `node:`), y solo lo que se usa: `estatic:fs` (`readFileSync`, `writeFileSync`, `existsSync`…,
  que devuelven `Result`), `estatic:child_process` (`spawnSync(programa, [args])` → `.status`, `.stdout`), `estatic:process`
  (`process.env["HOME"] ?? ""`), `estatic:json`, `estatic:path`, `estatic:number`.
- De pro-agent: `pro-agent/common` (`record`, `parseTranscript`, `option`, `shellQuote`), `pro-agent/views` (`line`, `field`) y
  `pro-agent/panel` (`paintPanel`, `panelWidth`, `panelHeight`).
- De `easy-tui/tui` (o `easy-ui/tui`, es lo mismo): `View`, `signal`, `theme`, `Column`, `Row`, `Text`, `Empty`, `Box`, `Meter`, `ProgressBar`, `List`, `Table`,
  `TextInput`, `Button`… Los colores salen de `theme()`: `accent`, `muted`, `success`, `warning`, `danger`, `primary`, `fg`.

## Ejemplo: una orden

```ts
import { parseTranscript } from "pro-agent/common";

@dlexport("plugin_info") function info(): string { return "eco\ncommand:eco\ncommand:eco: repite lo que escribes"; }

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  return ok("done\n" + parsed.value().contents[0].trim());   // el registro args: lo escrito tras /eco
}
```

## Ejemplo: un panel que se actualiza solo

```ts
import { View, signal, theme, Column, Row, Text, Meter } from "easy-tui/tui";
import { parseFloat } from "estatic:number";
import { record } from "pro-agent/common";
import { paintPanel, panelWidth } from "pro-agent/panel";

const load = signal<number>(0);

function Carga(): View {
  return Column({ width: panelWidth.get() },
    Row({},
      Text("carga", { color: theme().muted }),
      Text(`${load.get()}`, { color: load.get() > 4 ? theme().danger : theme().success, bold: true })),
    Meter({ value: Math.min(1, load.get() / 8), segments: 8 }));
}

@dlexport("plugin_info") function info(): string { return "carga\npanel:right:carga,boot:carga,event:carga\npanel:right:carga: carga del equipo"; }

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "panel:right:carga") return ok(paintPanel("carga", Carga, payload));
  if (service == "boot:carga") return ok(record("run", "carga\nwhile :; do cut -d' ' -f1 /proc/loadavg; sleep 5; done"));
  if (payload.startsWith("line\n")) load.set(parseFloat(payload.substring(5)));
  return ok(record("refresh", "carga"));
}
```

## Ejemplo: una ventana con un campo

```ts
import { View, signal, Column, Text, TextInput } from "easy-tui/tui";
import { record } from "pro-agent/common";
import { paintPanel } from "pro-agent/panel";

const draft = signal<string>("");
let asked: string = "";      // lo que hay que hacer tras la tecla

function Nota(): View {
  return Column({ gap: 1 },
    Text("¿Qué hay que recordar?"),
    TextInput({ bind: draft, width: 40, onSubmit: (text: string) => { asked = record("insert", text) + record("close", "nota"); } }));
}

@dlexport("plugin_info") function info(): string { return "nota\npanel:float:nota,command:nota\ncommand:nota: apunta algo"; }

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "command:nota") { draft.set(""); return ok("open\nnota"); }
  asked = "";
  const drawn: string = paintPanel("Nota", Nota, payload);
  return ok(drawn + asked);
}
```

## Ejemplo: una herramienta para el modelo

```ts
import { shellQuote } from "pro-agent/common";
import { field } from "pro-agent/views";

@dlexport("plugin_info") function info(): string { return "contar\ntool:contar\ntool:contar: cuenta líneas"; }

@dlexport("plugin_schema") function schema(): string {
  return "{\"name\":\"contar\",\"description\":\"Cuenta las líneas de un fichero\",\"parameters\":{\"type\":\"object\",\"properties\":{\"path\":{\"type\":\"string\"}},\"required\":[\"path\"]}}";
}

@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const path: string = field(payload, "path");
  if (path.length == 0) return err<string>("falta path");
  return ok("exec\n10\nwc -l -- " + shellQuote(path));
}
```

Plugins de verdad para leer, con `show`: `git` (un panel con un proceso), `models` (órdenes y una lista), `grep` (herramienta).
