# pro-agent: agente con plugins dinámicos

Un agente básico donde todo lo sustituible es un **plugin**: una librería
dinámica (`.so` / `.dylib`) cargada con `dlopen` a través de `lib/plugin` (binding propia).
El núcleo (`agent.ts`, en Estatic) solo carga plugins, registra los servicios que
ofrecen y ejecuta el bucle *modelo → herramienta → modelo*.

| Servicio | Quién lo ofrece | Qué hace |
|---|---|---|
| `llm` | `llm_mock`, `llm_deepseek` | recibe la transcripción y responde texto o pide una herramienta |
| `tool:<nombre>` | `tool_time`, `tool_files` | ejecuta una herramienta |
| `session:append` | `session_log` | guarda cada mensaje (opcional) |

Cambiar de modelo, quitar una herramienta o añadir otra es editar el `.conf`:
no hay que recompilar el agente.

## Probarlo

```bash
./build.sh                               # compila los plugins a build/
etsc build --config estatic.config.json      # genera build/agent
build/agent mock.conf "¿qué hora es?"      # modelo simulado, sin red
build/agent mock.conf "lee mock.conf"

export DEEPSEEK_API_KEY=...                           # con DeepSeek (necesita curl)
build/agent deepseek.conf "¿qué ficheros hay en la carpeta plugins?"

./test.sh                                # pruebas (incluye un servidor falso de la API)
```

Requiere `etsc` instalado, `g++`, y `curl` solo para el plugin de DeepSeek.

## Configuración

Una orden por línea (`#` comenta):

```
plugin build/libllm_mock.so    # ruta relativa a la carpeta del .conf
option max_steps 6             # opción: la reciben el núcleo y TODOS los plugins
```

Opciones del núcleo: `max_steps` (8 por defecto) y `system` (mensaje de sistema).
Opciones de los plugins incluidos: `llm_model` (obligatoria con DeepSeek),
`llm_base_url`, `tool_root` (carpeta fuera de la cual no se lee), `session_file`.

## Escribir un plugin

Basta con incluir `lib/plugin/native/ets_plugin.h` y exportar
`ets_plugin_entry`, que devuelve una `EtsPlugin` (nombre, servicios que ofrece,
descripción, `configure` opcional, `call` y `release`). Mira `plugins/tool_time.cpp`:
son unas 20 líneas. La ABI es C, así que sirve cualquier lenguaje que exporte
símbolos C.

Protocolo (todo texto, sin NUL):

- `llm` recibe registros `<rol> <bytes>\n<contenido>\n` (roles `system`, `user`,
  `assistant`, `tool`) y responde `text\n<contenido>` o `tool\n<herramienta>\n<argumento>`.
- `tool:<nombre>` recibe el argumento y devuelve el resultado.
- Los errores se devuelven por `*error` (nunca excepciones a través de la frontera).

## Límites y seguridad

- Un plugin es **código nativo con todos los permisos del proceso**: carga solo
  plugins en los que confíes. No hay aislamiento.
- `tool_files` rechaza rutas que salgan de `tool_root` (`..`, enlaces simbólicos,
  rutas absolutas) y lee como mucho 64 KiB. No hay herramienta para ejecutar órdenes.
- El plugin de DeepSeek pasa la clave a `curl` por un fichero temporal `0600`, no por la
  línea de órdenes. Las herramientas se piden con una línea `CALL <herramienta> <argumento>`
  (protocolo de texto, no las herramientas nativas de la API).
- Los plugins se cargan una vez al arrancar; no hay recarga en caliente.
- Un plugin y el programa comparten la libc. Si un plugin usa otro runtime de C++, no pases
  objetos de C++ por la ABI: solo texto.
- Solo Linux y macOS.
