// Plugin "llm": modelo simulado y determinista, para probar el bucle sin red.
//   - si el usuario menciona la hora          -> pide la herramienta `time`
//   - si dice "lee <fichero>"                 -> pide `read_file <fichero>`
//   - tras una herramienta                    -> responde con su resultado
//   - en cualquier otro caso                  -> repite lo que dijo el usuario
// Respuesta: "text\n<contenido>" o "tool\n<herramienta>\n<argumento>".
#include "plugin_util.hpp"

static char* call(const char* service, const char* payload, char** error) {
    if (std::strcmp(service, "llm") != 0) return pu::fail(error, std::string("servicio desconocido: ") + service);
    std::vector<pu::Record> records;
    if (!pu::parseTranscript(payload, records) || records.empty()) return pu::fail(error, "transcripción vacía o mal formada");
    const pu::Record& last = records.back();
    if (last.role == "tool") return pu::dup("text\nResultado de la herramienta: " + last.content);
    if (last.role != "user") return pu::fail(error, "el último mensaje debe ser del usuario o de una herramienta");
    const std::string& said = last.content;
    if (said.find("hora") != std::string::npos) return pu::dup("tool\ntime\n");
    if (said.rfind("lee ", 0) == 0) return pu::dup("tool\nread_file\n" + said.substr(4));
    return pu::dup("text\neco: " + said);
}

static const EtsPlugin plugin = {
    ETS_PLUGIN_ABI, "llm-mock", "llm",
    "llm: modelo simulado (pruebas sin red)",
    nullptr, call, pu::release};

extern "C" const EtsPlugin* ets_plugin_entry(void) { return &plugin; }
