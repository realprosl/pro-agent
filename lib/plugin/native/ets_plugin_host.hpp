// Host de plugins dinámicos (estatic:plugin): carga librerías .so/.dylib con
// dlopen que exportan la ABI C de ets_plugin.h y les pasa servicios como texto.
// Solo cabeceras: el único enlace extra es -ldl.
#pragma once
#include <dlfcn.h>
#include <cstdlib>
#include <string>
#include <vector>
#include "runtime/ets_result.hpp"
#include "ets_plugin.h"

namespace estatic_plugin {

struct Loaded {
    void* library = nullptr;
    const EtsPlugin* plugin = nullptr;
};

inline std::vector<Loaded>& table() {
    static std::vector<Loaded> loaded;  // el handle es índice + 1; 0 nunca es válido
    return loaded;
}

inline Loaded* find(double handle) {
    const long index = static_cast<long>(handle) - 1;
    if (index < 0 || static_cast<size_t>(index) >= table().size()) return nullptr;
    Loaded& entry = table()[static_cast<size_t>(index)];
    return entry.plugin ? &entry : nullptr;
}

inline std::string takeError(const EtsPlugin* plugin, char* error, const char* fallback) {
    std::string message = error ? std::string(error) : std::string(fallback);
    if (error && plugin->release) plugin->release(error);
    return message;
}

// Carga un plugin y devuelve su handle (>= 1).
inline ets::Result<double, std::string> load(const std::string& path) {
    void* library = dlopen(path.c_str(), RTLD_NOW | RTLD_LOCAL);
    if (!library) return ets::Result<double, std::string>::failure(std::string("dlopen: ") + dlerror());
    void* symbol = dlsym(library, "ets_plugin_entry");
    if (!symbol) {
        dlclose(library);
        return ets::Result<double, std::string>::failure(path + ": falta el símbolo ets_plugin_entry");
    }
    const EtsPlugin* plugin = reinterpret_cast<EtsPluginEntry>(symbol)();
    if (!plugin || plugin->abi != ETS_PLUGIN_ABI || !plugin->name || !plugin->provides || !plugin->call) {
        dlclose(library);
        return ets::Result<double, std::string>::failure(path + ": ABI de plugin no compatible (se esperaba la " + std::to_string(ETS_PLUGIN_ABI) + ")");
    }
    table().push_back(Loaded{library, plugin});
    return ets::Result<double, std::string>::success(static_cast<double>(table().size()));
}

inline std::string name(double handle) { Loaded* l = find(handle); return l ? l->plugin->name : ""; }
inline std::string provides(double handle) { Loaded* l = find(handle); return l ? l->plugin->provides : ""; }
inline std::string describe(double handle) {
    Loaded* l = find(handle);
    return (l && l->plugin->describe) ? l->plugin->describe : "";
}

// Pasa opciones "clave=valor" (una por línea) al plugin; sin configure() no hace nada.
inline ets::Result<bool, std::string> configure(double handle, const std::string& options) {
    Loaded* l = find(handle);
    if (!l) return ets::Result<bool, std::string>::failure("handle de plugin no válido");
    if (!l->plugin->configure) return ets::Result<bool, std::string>::success(true);
    char* error = nullptr;
    if (l->plugin->configure(options.c_str(), &error) != 0)
        return ets::Result<bool, std::string>::failure(std::string(l->plugin->name) + ": " + takeError(l->plugin, error, "configure falló"));
    return ets::Result<bool, std::string>::success(true);
}

inline ets::Result<std::string, std::string> call(double handle, const std::string& service, const std::string& payload) {
    Loaded* l = find(handle);
    if (!l) return ets::Result<std::string, std::string>::failure("handle de plugin no válido");
    char* error = nullptr;
    char* out = l->plugin->call(service.c_str(), payload.c_str(), &error);
    if (!out) return ets::Result<std::string, std::string>::failure(std::string(l->plugin->name) + ": " + takeError(l->plugin, error, "el servicio falló"));
    std::string text(out);
    if (l->plugin->release) l->plugin->release(out);
    return ets::Result<std::string, std::string>::success(std::move(text));
}

inline bool unload(double handle) {
    Loaded* l = find(handle);
    if (!l) return false;
    dlclose(l->library);
    *l = Loaded{};
    return true;
}

}  // namespace estatic_plugin
