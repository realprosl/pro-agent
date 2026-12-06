// Utilidades compartidas por los plugins de ejemplo (no forman parte de la ABI).
#pragma once
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>
#include "ets_plugin.h"

namespace pu {

inline char* dup(const std::string& s) {
    char* p = static_cast<char*>(std::malloc(s.size() + 1));
    std::memcpy(p, s.c_str(), s.size() + 1);
    return p;
}
inline char* fail(char** error, const std::string& message) {
    if (error) *error = dup(message);
    return nullptr;
}
inline void release(char* memory) { std::free(memory); }

// Valor de `clave=valor` en un bloque de opciones (una por línea).
inline std::string option(const std::string& options, const std::string& key, const std::string& fallback = "") {
    size_t pos = 0;
    while (pos <= options.size()) {
        size_t end = options.find('\n', pos);
        if (end == std::string::npos) end = options.size();
        const std::string line = options.substr(pos, end - pos);
        if (line.size() > key.size() && line.compare(0, key.size(), key) == 0 && line[key.size()] == '=')
            return line.substr(key.size() + 1);
        pos = end + 1;
    }
    return fallback;
}

struct Record { std::string role, content; };

// Transcripción: registros "<rol> <bytes>\n<contenido>\n" (el contenido puede llevar saltos de línea).
inline bool parseTranscript(const std::string& text, std::vector<Record>& out) {
    size_t pos = 0;
    while (pos < text.size()) {
        const size_t eol = text.find('\n', pos);
        if (eol == std::string::npos) return false;
        const std::string header = text.substr(pos, eol - pos);
        const size_t space = header.find(' ');
        if (space == std::string::npos) return false;
        const size_t length = static_cast<size_t>(std::strtoull(header.c_str() + space + 1, nullptr, 10));
        if (eol + 1 + length > text.size()) return false;
        out.push_back(Record{header.substr(0, space), text.substr(eol + 1, length)});
        pos = eol + 1 + length + 1;  // salta el "\n" final del registro
    }
    return true;
}

}  // namespace pu
