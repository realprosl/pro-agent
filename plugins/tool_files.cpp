// Plugin "tool:read_file" y "tool:list_dir": leen dentro de una carpeta raíz
// (opción tool_root, por defecto "."). Se resuelve con realpath y se rechaza
// cualquier ruta que salga de la raíz (.., enlaces simbólicos, rutas absolutas).
#include <climits>
#include <cstdio>
#include <dirent.h>
#include <sys/stat.h>
#include <algorithm>
#include "plugin_util.hpp"

static std::string root = ".";
static const size_t kMaxRead = 64 * 1024;

static int configure(const char* options, char** error) {
    char resolved[PATH_MAX];
    const std::string wanted = pu::option(options, "tool_root", ".");
    if (!realpath(wanted.c_str(), resolved)) { pu::fail(error, "tool_root no existe: " + wanted); return 1; }
    root = resolved;
    return 0;
}

// Ruta real dentro de root, o "" si no existe o se sale de ella.
static std::string inside(const std::string& relative) {
    char resolved[PATH_MAX];
    if (!realpath((root + "/" + relative).c_str(), resolved)) return "";
    const std::string real = resolved;
    if (real != root && real.compare(0, root.size() + 1, root + "/") != 0) return "";
    return real;
}

static char* call(const char* service, const char* payload, char** error) {
    std::string arg = payload;
    while (!arg.empty() && (arg.back() == '\n' || arg.back() == ' ')) arg.pop_back();
    if (arg.empty()) arg = ".";
    const std::string real = inside(arg);
    if (real.empty()) return pu::fail(error, "ruta no permitida o inexistente: " + arg);
    struct stat info{};
    if (stat(real.c_str(), &info) != 0) return pu::fail(error, "no se puede leer: " + arg);
    if (std::strcmp(service, "tool:read_file") == 0) {
        if (!S_ISREG(info.st_mode)) return pu::fail(error, "no es un fichero: " + arg);
        FILE* file = std::fopen(real.c_str(), "rb");
        if (!file) return pu::fail(error, "no se puede abrir: " + arg);
        std::string data(kMaxRead, '\0');
        data.resize(std::fread(data.data(), 1, kMaxRead, file));
        std::fclose(file);
        if (static_cast<size_t>(info.st_size) > kMaxRead) data += "\n[truncado a 64 KiB]";
        return pu::dup(data);
    }
    if (std::strcmp(service, "tool:list_dir") == 0) {
        if (!S_ISDIR(info.st_mode)) return pu::fail(error, "no es una carpeta: " + arg);
        DIR* dir = opendir(real.c_str());
        if (!dir) return pu::fail(error, "no se puede abrir la carpeta: " + arg);
        std::vector<std::string> names;
        while (dirent* entry = readdir(dir)) {
            const std::string name = entry->d_name;
            if (name == "." || name == "..") continue;
            struct stat child{};
            const bool isDir = stat((real + "/" + name).c_str(), &child) == 0 && S_ISDIR(child.st_mode);
            names.push_back(isDir ? name + "/" : name);
        }
        closedir(dir);
        std::sort(names.begin(), names.end());
        std::string out;
        for (const std::string& name : names) out += name + "\n";
        return pu::dup(out);
    }
    return pu::fail(error, std::string("servicio desconocido: ") + service);
}

static const EtsPlugin plugin = {
    ETS_PLUGIN_ABI, "tool-files", "tool:read_file,tool:list_dir",
    "tool:read_file: lee un fichero de texto; el argumento es su ruta relativa\n"
    "tool:list_dir: lista una carpeta; el argumento es su ruta relativa (vacío = la raíz)",
    configure, call, pu::release};

extern "C" const EtsPlugin* ets_plugin_entry(void) { return &plugin; }
