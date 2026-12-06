// Plugin "llm": cliente de la API de chat de DeepSeek (o cualquier servidor
// compatible con /chat/completions). Usa el binario `curl` (sin libcurl ni
// dependencias de enlace).
//
// Opciones: llm_model (obligatoria), llm_base_url (por defecto https://api.deepseek.com).
// La clave va en la variable de entorno DEEPSEEK_API_KEY (nunca en la línea de órdenes).
//
// Herramientas: el plugin le pide al modelo que, para usar una, responda con una
// sola línea `CALL <herramienta> <argumento>`; la traduce a "tool\n<nombre>\n<arg>".
// Cualquier otra respuesta es "text\n<contenido>".
#include <cctype>
#include <cstdio>
#include <unistd.h>
#include "plugin_util.hpp"

static std::string model, baseUrl = "https://api.deepseek.com";

static int configure(const char* options, char** error) {
    model = pu::option(options, "llm_model");
    const std::string url = pu::option(options, "llm_base_url");
    if (!url.empty()) baseUrl = url;
    for (char c : baseUrl)
        if (!(std::isalnum(static_cast<unsigned char>(c)) || std::strchr(":/._-", c))) { pu::fail(error, "llm_base_url contiene caracteres no permitidos"); return 1; }
    if (model.empty()) { pu::fail(error, "falta la opción llm_model"); return 1; }
    return 0;
}

static std::string jsonString(const std::string& s) {
    std::string out = "\"";
    for (unsigned char c : s) {
        switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20) { char b[8]; std::snprintf(b, sizeof b, "\\u%04x", c); out += b; }
                else out += static_cast<char>(c);
        }
    }
    return out + "\"";
}

static void utf8(std::string& out, unsigned cp) {
    if (cp < 0x80) out += static_cast<char>(cp);
    else if (cp < 0x800) { out += static_cast<char>(0xC0 | (cp >> 6)); out += static_cast<char>(0x80 | (cp & 0x3F)); }
    else if (cp < 0x10000) { out += static_cast<char>(0xE0 | (cp >> 12)); out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F)); out += static_cast<char>(0x80 | (cp & 0x3F)); }
    else { out += static_cast<char>(0xF0 | (cp >> 18)); out += static_cast<char>(0x80 | ((cp >> 12) & 0x3F)); out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F)); out += static_cast<char>(0x80 | (cp & 0x3F)); }
}

// Texto del primer "content": "..." tras "message" en la respuesta. false si no hay.
static bool messageContent(const std::string& json, std::string& out) {
    size_t pos = json.find("\"message\"");
    if (pos == std::string::npos) return false;
    pos = json.find("\"content\"", pos);
    if (pos == std::string::npos) return false;
    pos = json.find(':', pos + 9);
    if (pos == std::string::npos) return false;
    while (++pos < json.size() && (json[pos] == ' ' || json[pos] == '\n')) {}
    if (pos >= json.size() || json[pos] != '"') return false;  // null u otro tipo
    for (++pos; pos < json.size(); ++pos) {
        const char c = json[pos];
        if (c == '"') return true;
        if (c != '\\') { out += c; continue; }
        if (++pos >= json.size()) return false;
        switch (json[pos]) {
            case 'n': out += '\n'; break;
            case 't': out += '\t'; break;
            case 'r': out += '\r'; break;
            case 'b': out += '\b'; break;
            case 'f': out += '\f'; break;
            case 'u': {
                if (pos + 4 >= json.size()) return false;
                unsigned cp = static_cast<unsigned>(std::strtoul(json.substr(pos + 1, 4).c_str(), nullptr, 16));
                pos += 4;
                if (cp >= 0xD800 && cp < 0xDC00 && json.compare(pos + 1, 2, "\\u") == 0 && pos + 6 < json.size()) {
                    const unsigned low = static_cast<unsigned>(std::strtoul(json.substr(pos + 3, 4).c_str(), nullptr, 16));
                    cp = 0x10000 + ((cp - 0xD800) << 10) + (low - 0xDC00);
                    pos += 6;
                }
                utf8(out, cp);
                break;
            }
            default: out += json[pos];  // \" \\ \/
        }
    }
    return false;
}

static std::string shellQuote(const std::string& s) {
    std::string out = "'";
    for (char c : s) { if (c == '\'') out += "'\\''"; else out += c; }
    return out + "'";
}

static std::string tempFile(const std::string& content, std::string& error) {
    char name[] = "/tmp/ets-llm-XXXXXX";
    const int fd = mkstemp(name);  // 0600
    if (fd < 0) { error = "no se puede crear un fichero temporal"; return ""; }
    const ssize_t written = write(fd, content.data(), content.size());
    close(fd);
    if (written != static_cast<ssize_t>(content.size())) { unlink(name); error = "no se puede escribir el fichero temporal"; return ""; }
    return name;
}

static char* call(const char* service, const char* payload, char** error) {
    if (std::strcmp(service, "llm") != 0) return pu::fail(error, std::string("servicio desconocido: ") + service);
    const char* key = std::getenv("DEEPSEEK_API_KEY");
    if (!key || !*key) return pu::fail(error, "falta la variable de entorno DEEPSEEK_API_KEY");
    std::vector<pu::Record> records;
    if (!pu::parseTranscript(payload, records) || records.empty()) return pu::fail(error, "transcripción vacía o mal formada");

    const std::string protocol =
        "\n\nPara usar una herramienta responde SOLO con una línea: CALL <herramienta> <argumento>. "
        "Recibirás el resultado y podrás seguir. Cuando tengas la respuesta final, responde con texto normal.";
    std::string messages;
    bool hasSystem = false;
    for (const pu::Record& r : records) {
        std::string role = r.role, content = r.content;
        if (role == "system") { content += protocol; hasSystem = true; }
        if (role == "tool") { role = "user"; content = "Resultado de la herramienta:\n" + content; }
        if (!messages.empty()) messages += ",";
        messages += "{\"role\":" + jsonString(role) + ",\"content\":" + jsonString(content) + "}";
    }
    if (!hasSystem) messages = "{\"role\":\"system\",\"content\":" + jsonString(protocol.substr(2)) + "}," + messages;
    const std::string body = "{\"model\":" + jsonString(model) + ",\"stream\":false,\"messages\":[" + messages + "]}";

    std::string problem;
    const std::string bodyFile = tempFile(body, problem);
    if (bodyFile.empty()) return pu::fail(error, problem);
    // La clave va en un fichero 0600 de curl (-K), no en la línea de órdenes (ps).
    const std::string configFile = tempFile(std::string("header = \"Authorization: Bearer ") + key + "\"\nheader = \"Content-Type: application/json\"\n", problem);
    if (configFile.empty()) { unlink(bodyFile.c_str()); return pu::fail(error, problem); }

    const std::string command = "curl -sS -m 120 -K " + shellQuote(configFile) + " --data-binary @" + shellQuote(bodyFile) +
                                " " + shellQuote(baseUrl + "/chat/completions") + " 2>&1";
    std::string output;
    FILE* pipe = popen(command.c_str(), "r");
    if (pipe) {
        char buffer[4096];
        size_t n;
        while ((n = std::fread(buffer, 1, sizeof buffer, pipe)) > 0) output.append(buffer, n);
        if (pclose(pipe) != 0 && output.empty()) output = "curl falló";
    } else output = "no se puede ejecutar curl";
    unlink(bodyFile.c_str());
    unlink(configFile.c_str());

    std::string text;
    if (!messageContent(output, text)) return pu::fail(error, "respuesta sin contenido: " + output.substr(0, 300));
    if (text.rfind("CALL ", 0) == 0) {
        std::string line = text.substr(5, text.find('\n') == std::string::npos ? std::string::npos : text.find('\n') - 5);
        const size_t space = line.find(' ');
        const std::string tool = line.substr(0, space);
        const std::string arg = space == std::string::npos ? "" : line.substr(space + 1);
        return pu::dup("tool\n" + tool + "\n" + arg);
    }
    return pu::dup("text\n" + text);
}

static const EtsPlugin plugin = {
    ETS_PLUGIN_ABI, "llm-deepseek", "llm",
    "llm: DeepSeek (API compatible con chat/completions, vía curl)",
    configure, call, pu::release};

extern "C" const EtsPlugin* ets_plugin_entry(void) { return &plugin; }
