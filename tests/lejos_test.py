"""Usar pro-agent desde otro equipo: dictar con su micrófono y entrar en una cuenta con su navegador. Con grabadora,
transcripción, navegador y modelo de mentira. Necesita $ENTRAR, tests/plugin_entrar.ts compilado."""
import fcntl, os, pty, re, select, shutil, signal, socket, struct, subprocess, sys, tempfile, termios, time, urllib.request

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
home, away, work = (os.path.realpath(tempfile.mkdtemp()) for _ in range(3)); program = here + "/build/pro-agent"; failures = 0
def check(name, ok, detail=""):
    global failures
    print(("ok   " if ok else "FALLO ") + name)
    if not ok: failures += 1; print(detail)

port_file, log = home + "/port", home + "/requests.log"
model = subprocess.Popen([sys.executable, "-I", here + "/tests/fake_stream_server.py", port_file, log], stderr=subprocess.DEVNULL)
for _ in range(50):
    if os.path.exists(port_file) and os.path.getsize(port_file): break
    time.sleep(0.1)
api = "http://127.0.0.1:" + open(port_file).read()
conf = home + "/test.conf"
def write(use=""): open(conf, "w").write("".join("plugin %s/build/lib%s.so\n" % (here, p) for p in ["llm_openai", "tool_bash", "commands", "welcome", "conversation", "prompt", "complete", "ask", "choose", "status", "usage", "permissions", "attach", "voice"]) + "plugin %s\noption llm_model fake\noption llm_base_url %s\noption tool_root .\nvoice deepseek\noption voice_deepseek_url %s/v1/tools/asr\noption voice_button off\n%s" % (os.environ["ENTRAR"], api, api, use))
write()

# Lo que hay en el otro equipo. En el servidor no hay ni grabadora ni navegador.
bin_ = away + "/bin"; os.mkdir(bin_)
def tool(name, text): open(bin_ + "/" + name, "w").write(text); os.chmod(bin_ + "/" + name, 0o755)
tool("parecord", "#!" + sys.executable + """ -I
import array, math, os, random, sys, time
out = open(sys.argv[-1], "wb", buffering=0); mode = open(os.environ["HOME"] + "/modo").read(); t = 0
if mode == "roto": sys.exit("Connection refused")
while True:
    loud = mode != "callado" and 0.6 < t < (1.6 if mode == "habla" else 99)
    out.write(array.array("h", [int(math.sin(i * 0.2) * 8000) if loud else random.randint(-30, 30) for i in range(1600)]).tobytes()); t += 0.1; time.sleep(0.1)
""")
tool("paplay", "#!/bin/sh\nexit 0\n"); tool("xdg-open", '#!/bin/sh\nprintf %s "$1" > "$HOME/abierto"\n')
def mode(how): open(away + "/modo", "w").write(how)
recording = lambda: subprocess.run(["pgrep", "-f", bin_ + "/parecor[d]"], capture_output=True).stdout

env = {k: v for k, v in os.environ.items() if not k.startswith(("OPENAI_", "PRO_AGENT"))}; env.update(HOME=home, DEEPSEEK_API_KEY="test-key", TERM="xterm")
def free():
    with socket.socket() as s: s.bind(("127.0.0.1", 0)); return s.getsockname()[1]
KEY = subprocess.run([program, "--server-key"], env=env, capture_output=True, text=True).stdout.strip(); PORT = free()
def serve():
    p = subprocess.Popen([program, "--config", conf, "--serve", "--port", str(PORT)], cwd=work, env=env, stdin=subprocess.DEVNULL, stdout=open(home + "/out", "w"), stderr=subprocess.STDOUT)
    for _ in range(100):
        try: socket.create_connection(("127.0.0.1", PORT), 0.2).close(); return p
        except OSError: time.sleep(0.1)
class Term:
    def __init__(self):
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            time.sleep(0.2)
            for number in (signal.SIGINT, signal.SIGQUIT): signal.signal(number, signal.SIG_DFL)
            os.execve(program, ["pro-agent", "--connect", "http://127.0.0.1:%d" % PORT], dict(env, HOME=away, PATH=bin_ + ":" + env["PATH"]))
        self.raw, self.rows = b"", {}; fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 100, 0, 0))
        self.read(1.5)
        if b"Clave de" in self.raw: self.type(KEY + "\n")
        self.wait("herramientas:")
    def read(self, seconds):
        end = time.time() + seconds
        while time.time() < end:
            if not select.select([self.fd], [], [], 0.05)[0]: continue
            try: self.raw += os.read(self.fd, 65536)
            except OSError: return
        for m in re.finditer(rb"\x1b\[2J|\x1b\[(\d+);1H(.*?)(?=\x1b\[\d+;1H|\x1b\[2J|$)", self.raw, re.S):
            if m.group(1) is None: self.rows = {}
            else: self.rows[int(m.group(1))] = re.sub(r"\x1b\[[?0-9;]*[A-Za-z]", "", m.group(2).decode(errors="replace"))
    def text(self): return "\n".join(self.rows.get(i, "").rstrip() for i in range(1, 41))
    def wait(self, needle, seconds=10):
        end = time.time() + seconds
        while time.time() < end:
            self.read(0.1)
            if (needle(self.text()) if callable(needle) else needle in self.text()): return True
        return False
    def type(self, text): os.write(self.fd, text.encode()); time.sleep(0.15)
    def close(self):
        try: self.type("\x03")
        except OSError: pass
        for _ in range(60):
            self.read(0.05)
            if os.waitpid(self.pid, os.WNOHANG)[0]: return
        os.kill(self.pid, 9); os.waitpid(self.pid, 0)
def settle(test, seconds=8):
    end = time.time() + seconds
    while time.time() < end:
        if test(): return True
        time.sleep(0.1)
    return False
left = lambda: [f for f in os.listdir(away + "/.pro-agent/voice") + os.listdir(home + "/.pro-agent/voice") if f.startswith(("grabando", "parar"))]

# --- Dictar ---
mode("habla"); server = serve(); a = Term()
a.type("\x12"); check("ctrl+r graba en el equipo de quien lo pulsa", a.wait("escuchando") and bool(recording()), a.text())
check("al callar, el servidor lo transcribe y queda escrito", a.wait("Desde la «nube».") and "eco" not in a.text(), a.text())
kind, sent = open(log + ".voz", "rb").read().split(b"\n", 1); at = sent.index(b"RIFF"); size = struct.unpack("<I", sent[at + 4:at + 8])[0] + 8
check("llega un WAV de 16 kHz entero", struct.unpack("<HHI", sent[at + 20:at + 28]) == (1, 1, 16000) and 32000 < size < 200000 and len(sent) > at + size)
check("no queda nada grabado en ningún lado", settle(lambda: not left() and not recording()), left()); a.type("\x15")
mode("sigue"); a.type("\x12"); a.wait("escuchando"); time.sleep(1); a.type("\x12"); check("otro ctrl+r termina", a.wait("Desde la «nube».") and settle(lambda: not recording()), a.text()); a.type("\x15")
os.remove(log + ".voz"); a.type("\x12"); a.wait("escuchando"); a.type("\x1b"); check("esc lo cancela", a.wait("dictado cancelado") and settle(lambda: not recording() and not left()) and not os.path.exists(log + ".voz"), a.text())
mode("callado"); a.type("\x12"); check("si no se dice nada, lo cuenta", a.wait("no te he oído", 15), a.text())
mode("roto"); a.type("\x12"); check("sin micrófono, dice por qué", a.wait("no llega audio del micrófono: Connection refused", 15), a.text())
mode("sigue"); b = Term(); b.type("\x12"); b.wait("escuchando"); b.close(); check("si se va quien dictaba, se deja", a.wait("se ha cerrado la pantalla que grababa") and "escuchando" not in a.text() and settle(lambda: not recording()), a.text())

# --- Entrar en una cuenta ---
port = free(); a.type("/entrar %d\r" % port); check("abre la página en el equipo de quien lo pide", settle(lambda: os.path.exists(away + "/abierto")) and open(away + "/abierto").read() == "https://cuentas.example/entrar?a=1&b=2")
check("y dice qué hacer", a.wait("https://cuentas.example/entrar?a=1&b=2") and a.wait("pégala aquí"), a.text())
seen = len(open(log).read()) if os.path.exists(log) else 0
a.type("http://127.0.0.1:%d/auth/vuelta?code=secreto-1&state=x#nada\r" % port); check("pegar la dirección vale como si hubiera vuelto", a.wait("ha llegado code=secreto-1&state=x"), a.text())
check("y no le llega al modelo", "secreto-1" not in (open(log).read()[seen:] if os.path.exists(log) else "") and "eco:" not in a.text(), a.text())
port = free(); a.type("/entrar %d\r" % port); a.wait("pégala aquí"); time.sleep(0.5); urllib.request.build_opener(urllib.request.ProxyHandler({})).open("http://127.0.0.1:%d/auth/vuelta?code=directo" % port).read(); check("si el navegador vuelve solo, también", a.wait("ha llegado code=directo"), a.text())
a.type("http://127.0.0.1:%d/otra?x=1\r" % port); check("otra dirección es un mensaje normal", a.wait("eco: http://127.0.0.1:%d/otra?x=1" % port), a.text())
a.close(); server.kill(); server.wait()

model.kill()
for folder in (home, away, work): shutil.rmtree(folder)
print("todo bien" if not failures else "%d fallo(s)" % failures); sys.exit(1 if failures else 0)
