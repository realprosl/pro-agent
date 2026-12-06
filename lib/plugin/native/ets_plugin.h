/* ABI C de los plugins de Estatic (versión 1).
 *
 * Un plugin es una librería dinámica (.so / .dylib) que exporta UNA función:
 *
 *     const EtsPlugin* ets_plugin_entry(void);
 *
 * El host (estatic:plugin) la carga con dlopen, comprueba `abi` y le pasa
 * cadenas de texto: servicio + carga útil. Un plugin puede escribirse en C, en
 * C++ o en cualquier lenguaje que exporte símbolos C. No hay excepciones que
 * crucen la frontera: los errores se devuelven por `error`.
 *
 * Reglas de memoria: lo que devuelve `call` y lo que se escribe en `*error`
 * lo reserva el plugin con su propio asignador; el host lo devuelve con
 * `release` cuando termina de usarlo. Las cadenas son UTF-8 terminadas en NUL
 * (sin NUL embebido). `name`, `provides` y `describe` son estáticas.
 */
#ifndef ETS_PLUGIN_H
#define ETS_PLUGIN_H

#ifdef __cplusplus
extern "C" {
#endif

#define ETS_PLUGIN_ABI 1

typedef struct EtsPlugin {
    unsigned abi;          /* debe ser ETS_PLUGIN_ABI */
    const char* name;      /* nombre único del plugin, p. ej. "llm-mock" */
    const char* provides;  /* servicios que ofrece, separados por comas: "llm" o "tool:time" */
    const char* describe;  /* una línea por servicio: "tool:time: hora actual (sin argumento)" */
    /* Opcional (puede ser NULL). `options` son líneas "clave=valor". Devuelve 0 si va bien;
     * si no, un código distinto de 0 y un mensaje en *error. */
    int (*configure)(const char* options, char** error);
    /* Atiende un servicio. Devuelve el resultado, o NULL con *error relleno. */
    char* (*call)(const char* service, const char* payload, char** error);
    /* Libera lo que devolvió `call` o lo que se dejó en *error. */
    void (*release)(char* memory);
} EtsPlugin;

typedef const EtsPlugin* (*EtsPluginEntry)(void);

#ifdef __cplusplus
}
#endif
#endif
