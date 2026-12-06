// Plugin "tool:time": fecha y hora locales.
#include <ctime>
#include "plugin_util.hpp"

static char* call(const char* service, const char*, char** error) {
    if (std::strcmp(service, "tool:time") != 0) return pu::fail(error, std::string("servicio desconocido: ") + service);
    const std::time_t now = std::time(nullptr);
    char text[64];
    std::tm local{};
    localtime_r(&now, &local);
    std::strftime(text, sizeof text, "%Y-%m-%d %H:%M:%S", &local);
    return pu::dup(text);
}

static const EtsPlugin plugin = {
    ETS_PLUGIN_ABI, "tool-time", "tool:time",
    "tool:time: devuelve la fecha y la hora actuales (sin argumento)",
    nullptr, call, pu::release};

extern "C" const EtsPlugin* ets_plugin_entry(void) { return &plugin; }
