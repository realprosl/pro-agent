"""/plugin-create de extremo a extremo: pro-agent por líneas, contra el servidor falso, en un terminal. Necesita etsc."""
import json, os, pty, select, shutil, signal, subprocess, sys, tempfile, time

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
work = os.path.realpath(tempfile.mkdtemp()); home = os.path.realpath(tempfile.mkdtemp()); aside = os.path.realpath(tempfile.mkdtemp())
failures = 0
def check(name, ok, more=""):
    global failures
    print(("ok   " if ok else "FALLO ") + name)
    if not ok: failures += 1; print("     " + repr(more)[-1500:])
def read(path):
    with open(path) as f: return f.read()

log = os.path.join(aside, "requests.log"); port_file = os.path.join(aside, "port")
server = subprocess.Popen([sys.executable, "-I", os.path.join(here, "tests/fake_stream_server.py"), port_file, log])
while not (os.path.exists(port_file) and os.path.getsize(port_file)): time.sleep(0.1)

def config(name, *plugins):
    path = os.path.join(aside, name + ".conf")
    with open(path, "w") as f:
        f.write("".join("plugin %s/build/lib%s.so\n" % (here, p) for p in ["llm_openai", "tool_read", "commands", "audit", *plugins])
            + "option llm_model fake\noption llm_base_url http://127.0.0.1:%s\n" % read(port_file).strip())
    return path

# El PATH de siempre, sin etsc.
bare = os.path.join(aside, "sin_etsc"); os.makedirs(bare)
for folder in os.environ["PATH"].split(":"):
    for name in (os.listdir(folder) if os.path.isdir(folder) else []):
        if name != "etsc" and not os.path.lexists(bare + "/" + name): os.symlink(folder + "/" + name, bare + "/" + name)

class Agent:
    def __init__(self, conf, path=None):
        self.text = ""
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.chdir(work)
            for name in ["OPENAI_BASE_URL", "OPENAI_API_KEY", "OPENAI_MODEL"]: os.environ.pop(name, None)
            os.environ.update(HOME=home, DEEPSEEK_API_KEY="test-key", TERM="xterm", PATH=path or os.environ["PATH"])
            os.execv(os.path.join(here, "build/pro-agent"), ["pro-agent", "--config", conf])
        self.wait("› ")
    def wait(self, needle, seconds=20):
        end = time.time() + seconds
        while time.time() < end and needle not in self.text:
            if select.select([self.fd], [], [], 0.05)[0]:
                try: self.text += os.read(self.fd, 65536).decode(errors="replace").replace("\r\n", "\n")
                except OSError: break
        return needle in self.text
    def say(self, line, needle, seconds=20):
        """Escribe una línea y espera a `needle` en lo que sale detrás."""
        assert len(line.encode()) < 4000   # el terminal corta las líneas de más de 4096
        self.text = ""; os.write(self.fd, (line + "\n").encode())
        self.wait("\n"); self.text = self.text.split("\n", 1)[-1]
        found = self.wait(needle, seconds); self.wait("\0", 0.3)
        return found
    def close(self):
        os.close(self.fd)
        try: os.kill(self.pid, signal.SIGKILL)
        except ProcessLookupError: pass
        os.waitpid(self.pid, 0)

def asked(): return json.loads(read(log).strip().split("\n")[-1])["messages"] if os.path.exists(log) else []
def system(): return asked()[0]["content"]
title = "# Crear un plugin de pro-agent"
script = lambda *steps: "guion " + json.dumps(steps, ensure_ascii=False)
plugin = lambda name, word: ["plugin", {"name": name, "code": '''import { parseTranscript } from "pro-agent/common";
@dlexport("plugin_info") function info(): string { return "%s\\ncommand:%s\\ncommand:%s: saluda"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  const parsed = parseTranscript(payload);
  if (parsed.isOk() == false) return err<string>(parsed.error());
  return ok("done\\n%s " + parsed.value().contents[0]);
}
''' % (name, name, name, word)}]

full = config("todo", "tool_plugin", "plugin_create")
a = Agent(full)
a.say("hola", "eco: hola")
check("sin encargo no ocupa nada", title not in system(), system())
check("sin decir qué, cuenta cómo se usa", a.say("/plugin-create", "uso: /plugin-create"), a.text)
check("sale en /help", a.say("/help", "/plugin-create"), a.text)
check("el encargo llega al modelo", a.say("/plugin-create una orden que salude", "eco: Crea un plugin para pro-agent: una orden que salude"), a.text)
now = system()
check("con los pasos y la guía entera", title in now and read(here + "/docs/plugins.md").strip() in now, now)
check("y los plugins que ya hay", "- audit: lo que ha hecho el agente" in now and "- plugin-create: " in now, now)
check("la guía no llena la conversación", all(title not in str(m.get("content")) for m in asked()[1:]))
examples = [row.rsplit(": ", 1)[1] for row in now.split("Para leer con show")[1].split("\n\n")[0].split("\n")[1:]]
a.say(script(*[["plugin", {"show": one}] for one in examples]), "guion acabado")
shown = [m["content"] for m in asked() if m["role"] == "tool"]
check("los ejemplos que recomienda existen", len(shown) == len(examples) > 5 and all("plugin_info" in text for text in shown), [text[:80] for text in shown])
a.say("sigue", "eco: sigue"); check("sigue puesto mientras se habla", title in system())

check("pregunta antes de instalarlo", a.say(script(plugin("saludo", "buenas")), "número (nada: cancelar)", 120), a.text)
check("si se rechaza, el encargo sigue", a.say("1", "guion acabado") and "no ha querido" in asked()[-1]["content"] and a.say("otra vez", "eco: otra vez") and title in system(), a.text)
a.say(script(plugin("saludo", "buenas")), "número (nada: cancelar)", 120)
check("al aceptarlo se instala", a.say("2", "guion acabado", 300) and "instalado y cargado; ofrece command:saludo" in asked()[-1]["content"], a.text)
check("y funciona", a.say("/saludo Ana", "buenas Ana"), a.text)
a.say("gracias", "eco: gracias"); check("instalado, el contexto se quita solo", title not in system())

a.say("/plugin-create otra cosa", "eco: Crea un plugin"); check("el siguiente encargo sabe que ya está ese", title in system() and "- saludo: saluda" in system())
check("stop lo deja", a.say("/plugin-create stop", "Dejado") and a.say("ya", "eco: ya") and title not in system(), a.text)
check("y otra vez no hay nada que dejar", a.say("/plugin-create stop", "No hay ningún plugin en marcha"), a.text)
a.say("/plugin-create algo", "eco: Crea un plugin"); a.say("/plugin off plugin-create", "quitado"); a.say("fin", "eco: fin")
check("si se quita el plugin no queda ni la orden ni el contexto", title not in system() and a.say("/plugin-create x", "orden desconocida: /plugin-create"), a.text)
a.close(); shutil.rmtree(home + "/.pro-agent")

a = Agent(full, bare); count = read(log).count("\n")
check("sin etsc lo dice antes de gastar nada", a.say("/plugin-create algo", "hace falta etsc") and read(log).count("\n") == count, a.text); a.close()
a = Agent(config("sin_herramienta", "plugin_create"))
check("y sin quien los instale", a.say("/plugin-create algo", "falta el plugin tool-plugin") and read(log).count("\n") == count, a.text); a.close()

server.kill()
for folder in [work, home, aside]: shutil.rmtree(folder)
print("todo bien" if not failures else "%d fallo(s)" % failures)
sys.exit(1 if failures else 0)
