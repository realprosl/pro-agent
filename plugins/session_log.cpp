// Plugin "session:append": añade cada mensaje a un fichero de texto (opción
// session_file). Sin session_file no hace nada. Payload: "<rol>\n<contenido>".
#include <cstdio>
#include "plugin_util.hpp"

static std::string file;

static int configure(const char* options, char**) { file = pu::option(options, "session_file"); return 0; }

static char* call(const char* service, const char* payload, char** error) {
    if (std::strcmp(service, "session:append") != 0) return pu::fail(error, std::string("servicio desconocido: ") + service);
    if (file.empty()) return pu::dup("");
    FILE* out = std::fopen(file.c_str(), "ab");
    if (!out) return pu::fail(error, "no se puede abrir " + file);
    const std::string text = payload;
    const size_t eol = text.find('\n');
    const std::string role = eol == std::string::npos ? text : text.substr(0, eol);
    const std::string body = eol == std::string::npos ? "" : text.substr(eol + 1);
    std::fprintf(out, "[%s] %s\n", role.c_str(), body.c_str());
    std::fclose(out);
    return pu::dup("");
}

static const EtsPlugin plugin = {
    ETS_PLUGIN_ABI, "session-log", "session:append",
    "session:append: guarda un mensaje en el fichero de sesión",
    configure, call, pu::release};

extern "C" const EtsPlugin* ets_plugin_entry(void) { return &plugin; }
