# pro-agent: agente con plugins dinámicos, todo en Estatic

Un agente básico donde todo lo sustituible es un **plugin**. «Plugin» es una convención
**de este agente**, no de Estatic: un plugin es una librería dinámica escrita **solo en Estatic**
(`etsc build --shared`, funciones marcadas con `@dlexport`) que el agente carga con la
biblioteca estándar `estatic:dynlib`. El núcleo (`agent.ts`, `host.ts`) carga plugins, registra
los servicios que ofrecen y ejecuta el bucle *modelo → herramienta → modelo*.

| Servicio | Plugin | Qué hace |
|---|---|---|
| `llm` | `plugins/llm_mock.ts`, `plugins/llm_deepseek.ts` | recibe la transcripción y responde texto o pide una herramienta |
| `tool:<nombre>` | `plugins/tool_time.ts`, `plugins/tool_files.ts` | ejecuta una herramienta |
| `session:append` | `plugins/session_log.ts` | guarda cada mensaje (opcional) |

Cambiar de modelo, quitar una herramienta o añadir otra es editar el `.conf`: no hay que
recompilar el agente.

## Requisitos

Un `etsc` con `--shared`, `@dlexport` y `estatic:dynlib` (véase `docs/dynamic-libraries.md` en
estatic_ts; mientras no esté en la versión instalada, apunta `ESTC_ROOT` a un clon que lo tenga),
`g++` y `curl` (solo para el plugin de DeepSeek).

## Probarlo

```bash
./build.sh                                       # plugins/*.ts -> build/lib*.so
etsc build agent.ts --binary build/agent
build/agent mock.conf "¿qué hora es?"            # modelo simulado, sin red
build/agent mock.conf "lee mock.conf"

export DEEPSEEK_API_KEY=...                      # con DeepSeek
build/agent deepseek.conf "¿qué ficheros hay en la carpeta plugins?"

./test.sh                                        # pruebas (incluye un servidor falso de la API)
```

## Configuración

Una orden por línea (`#` comenta):

```
plugin build/libllm_mock.so    # ruta relativa a la carpeta del .conf
option max_steps 6             # opción: la reciben el núcleo y TODOS los plugins
```

Opciones del núcleo: `max_steps` (8 por defecto) y `system` (mensaje de sistema). Opciones de
los plugins incluidos: `llm_model` (obligatoria con DeepSeek; cambia el valor de `deepseek.conf`
por el modelo que uses), `llm_base_url`, `tool_root` (carpeta fuera de la cual no se lee),
`session_file`.

## Escribir un plugin

Un fichero `.ts` que exporta con `@dlexport` estas funciones (la convención del agente, ver
`host.ts`): `plugin_info()` devuelve `nombre\nservicios separados por comas\ndescripciones`;
`plugin_configure(opciones)` (opcional) recibe las opciones; `plugin_call(servicio, carga)` atiende un
servicio. Ejemplo mínimo:

```ts
@dlexport("plugin_info") function info(): string { return "tool-time\ntool:time\ntool:time: devuelve la hora"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> { return ok("..."); }
```

Se compila con `etsc build x.ts --shared --binary build/libx.so` (`./build.sh` lo hace para todos).
No hay C++ en el proyecto.

Protocolo (todo texto):

- `llm` recibe registros `<rol> <bytes>\n<contenido>\n` (roles `system`, `user`, `assistant`,
  `tool`) y responde `text\n<contenido>` o `tool\n<herramienta>\n<argumento>`.
- `tool:<nombre>` recibe el argumento y devuelve el resultado.
- Los errores van en el `Result`, nunca como excepciones.

## Límites y seguridad

- Un plugin es **código nativo con todos los permisos del proceso**: carga solo plugins de
  confianza. No hay aislamiento.
- `tool_files` rechaza rutas que salgan de `tool_root` (`..`, enlaces simbólicos, rutas absolutas),
  lee como mucho 64 KiB y no admite ficheros de más de 1 MiB. No hay herramienta para ejecutar órdenes.
- El plugin de DeepSeek pasa la clave y el cuerpo a `curl` por stdin, no por la línea de órdenes.
  Las herramientas se piden con una línea `CALL <herramienta> <argumento>` (protocolo de texto, no las
  herramientas nativas de la API). Probado contra un servidor falso, no contra la API real.
- Los plugins se cargan una vez al arrancar; no hay recarga en caliente.
- `tool_files` usa el binario `realpath`. Solo Linux y macOS (probado en Linux).
