"""pro-agent --serve y pro-agent-server de extremo a extremo: por la web y con pro-agent --connect, contra un modelo falso."""
import fcntl, http.client, os, pty, re, select, shutil, signal, socket, struct, subprocess, sys, tempfile, termios, time

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
home, away, work = (tempfile.mkdtemp() for _ in range(3))      # el servidor, el otro equipo y el proyecto
program = os.path.join(here, "build/pro-agent")
failures = 0

def check(name, ok, detail=""):
    global failures
    print(("ok   " if ok else "FALLO ") + name)
    if not ok: failures += 1; print(detail)

model_port, log = home + "/port", home + "/requests.log"
model = subprocess.Popen([sys.executable, "-I", here + "/tests/fake_stream_server.py", model_port, log])
for _ in range(50):
    if os.path.exists(model_port) and os.path.getsize(model_port): break
    time.sleep(0.1)
base = "".join("plugin %s/build/lib%s.so\n" % (here, p) for p in ["llm_openai", "tool_read", "tool_write", "tool_edit", "tool_bash", "commands", "welcome", "conversation", "prompt", "complete", "ask", "choose", "status", "usage", "agents", "manager", "permissions", "git"])
base += "option llm_model fake\noption llm_base_url http://127.0.0.1:%s\noption tool_root .\n" % open(model_port).read()
conf, grid = home + "/test.conf", home + "/matriz.conf"
open(conf, "w").write(base)
open(grid, "w").write(base + "columns 1fr 32\nrow 1fr conversation git\nrow auto status status\nrow auto prompt prompt\nrow 1 usage buttons\n")

env = {k: v for k, v in os.environ.items() if not k.startswith(("OPENAI_", "PRO_AGENT"))}
env.update(HOME=home, DEEPSEEK_API_KEY="test-key", TERM="xterm")
def run(*args): return subprocess.run([program, *args], cwd=work, env=env, capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=30)
def free():
    with socket.socket() as s: s.bind(("127.0.0.1", 0)); return s.getsockname()[1]

# --- La clave y dónde escucha ---
key = run("--server-key").stdout.strip()
check("la clave se inventa y no cambia", re.fullmatch("[0-9a-f]{32}", key) and run("--server-key").stdout.strip() == key, key)
check("solo la lee su dueño", os.stat(home + "/.pro-agent/keys").st_mode & 0o77 == 0)
for host in ["0.0.0.0", "8.8.8.8", "agente.ejemplo.com"]:
    r = run("--config", conf, "--serve", "--host", host); check("no arranca en " + host, r.returncode == 1 and "--host" in r.stderr + r.stdout or "HTTPS" in r.stderr + r.stdout, r.stderr)

def serve(config, *args):
    global PORT
    PORT = free()
    p = subprocess.Popen([program, "--config", config, "--serve", "--port", str(PORT), *args], cwd=work, env=env, stdin=subprocess.DEVNULL, stdout=open(home + "/out", "w"), stderr=subprocess.STDOUT)
    for _ in range(100):
        try: socket.create_connection(("127.0.0.1", PORT), 0.2).close(); break
        except OSError: time.sleep(0.1)
    return p

def ask(method, path, body=None, headers={}):
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=10); c.request(method, path, body, headers); r = c.getresponse(); text = r.read().decode(); c.close(); return r.status, r.headers, text

class Term:
    def __init__(self, columns=90, rows=30, address=None, home=away):
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.environ.clear(); os.environ.update(env); os.environ["HOME"] = home; time.sleep(0.2)
            for number in (signal.SIGINT, signal.SIGQUIT): signal.signal(number, signal.SIG_DFL)
            os.execv(program, ["pro-agent", "--connect", address or "http://127.0.0.1:%d" % PORT])
        self.W, self.H, self.raw, self.rows = columns, rows, b"", {}
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, columns, 0, 0))
    def read(self, seconds):
        end = time.time() + seconds
        while time.time() < end:
            if not select.select([self.fd], [], [], 0.05)[0]: continue
            try: self.raw += os.read(self.fd, 65536)
            except OSError: return
        for m in re.finditer(rb"\x1b\[2J|\x1b\[(\d+);1H(.*?)(?=\x1b\[\d+;1H|\x1b\[2J|$)", self.raw, re.S):
            if m.group(1) is None: self.rows = {}
            else: self.rows[int(m.group(1))] = re.sub(r"\x1b\[[?0-9;]*[A-Za-z]", "", m.group(2).decode(errors="replace"))
    def text(self): return "\n".join(self.rows.get(i, "").rstrip() for i in range(1, self.H + 1))
    def wait(self, needle, seconds=10):
        end = time.time() + seconds
        while time.time() < end:
            self.read(0.1)
            if (needle(self.text()) if callable(needle) else needle in self.text()): return True
        return False
    def type(self, text): os.write(self.fd, text.encode()); time.sleep(0.15)
    def ended(self):
        for _ in range(50):
            self.read(0.05)
            if os.waitpid(self.pid, os.WNOHANG)[0]: return True
        return False
    def close(self):
        try: self.type("\x03")
        except OSError: pass
        if self.ended(): return True
        os.kill(self.pid, 9); os.waitpid(self.pid, 0); return False

# --- Por el terminal ---
server = serve(conf, "--domain", "agente.ejemplo.com")
said = open(home + "/out").read(); check("dice cómo entrar, sin la clave", "https://agente.ejemplo.com/" in said and "--connect" in said and key not in said, said)
a = Term(); a.read(1.5); check("pide la clave", b"Clave de" in a.raw, a.raw)
a.type(key + "\n"); check("y con ella enseña la pantalla", a.wait("herramientas: read"), a.text()); check("sin enseñarla al escribir", key.encode() not in a.raw)
a.type("hola ñandú\r"); check("contesta", a.wait("eco: hola ñandú"), a.text())
b = Term(70, 24); check("la segunda vez no la pide, y se ve lo mismo", b.wait("eco: hola ñandú"), b.raw[-500:])
a.type("crea\r"); check("el permiso sale en los dos", a.wait("¿Permitir write?") and b.wait("¿Permitir write?"), b.text())
b.type("n"); check("y se contesta desde cualquiera", a.wait(lambda t: "¿Permitir write?" not in t), a.text())
a.wait(lambda t: "¿Permitir" in t, 2)
while "¿Permitir" in a.text(): a.type("n"); a.read(0.5)
check("no se ha escrito nada", not os.path.exists(work + "/sub/hola.py"))

# --- Se va quien lo pidió ---
a.wait(lambda t: "esc cancela" not in t, 5)
a.type("lento\r"); a.wait("¿Permitir bash?"); a.type("y"); a.wait("ejecutando bash")
check("ctrl+c solo cierra ese terminal", a.close() and server.poll() is None)
b.read(1); alive = subprocess.run(["pgrep", "-fx", "sleep 30"], capture_output=True, text=True).stdout.split()
check("lo que estaba haciendo sigue", bool(alive) and "ejecutando bash" in b.text(), b.text())
b.type("\x1b"); check("y se puede cancelar desde otro", b.wait("cancelado"), b.text())
b.type("/quit\r"); check("/quit cierra esa pantalla y no apaga el servidor", b.ended() and server.poll() is None)

# --- Por la web ---
check("la web pide la clave", 'type="password"' in ask("GET", "/")[2])
status, headers, _ = ask("POST", "/login", "clave=%s\r\n" % key); cookie = {"Cookie": headers["Set-Cookie"].split(";")[0]}
check("y con ella se entra", status == 303 and "app.js" in ask("GET", "/", None, cookie)[2])
check("también por el dominio", "app.js" in ask("GET", "/", None, dict(cookie, Host="agente.ejemplo.com", Origin="https://agente.ejemplo.com"))[2] and ask("GET", "/", None, dict(cookie, Host="otro.ejemplo.com"))[0] == 403)

# --- Reiniciar ---
server.terminate(); server.wait(); PORT_BEFORE = PORT
server = serve(conf, "--continue"); c = Term(); c.read(1.5); c.type(key + "\n")
check("tras reiniciar con --continue sigue la sesión", c.wait("sesión recuperada") and "sleep 30" in c.text(), c.text()); c.close()
server.terminate(); server.wait()
new = run("--new-server-key").stdout.strip(); check("la clave se puede cambiar", new != key and len(new) == 32)
server = serve(conf); check("y la cookie de antes ya no vale", 'type="password"' in ask("GET", "/", None, cookie)[2]); server.terminate(); server.wait()

# --- Una matriz con terminales de distinto tamaño ---
subprocess.run(["git", "init", "-q"], cwd=work); server = serve(grid)
def cpu(): return sum(int(x) for x in open("/proc/%d/stat" % server.pid).read().rsplit(")", 1)[1].split()[11:13])
def enter(*size):
    t = Term(*size); t.read(1.0)
    if b"Clave de" in t.raw: t.type(new + "\n")
    return t
a = enter(120, 40); a.wait("herramientas:"); b = enter(90, 26); b.wait("herramientas:"); time.sleep(1)
before = cpu(); a.read(1); b.read(1); used = cpu() - before
check("con dos tamaños se queda quieto", used < 40, "%d centésimas de CPU en 2 s" % used)
a.type("hola\r"); check("y se ve en los dos", a.wait("eco: hola") and b.wait("eco: hola"), b.text()); a.close(); b.close()

# --- Direcciones ---
def refused(address):
    t = Term(address=address); t.read(1.5); out = t.raw.decode(errors="replace"); t.close(); return out
check("no manda la clave sin cifrar por internet", "sin cifrar" in refused("http://ejemplo.com") and "sin cifrar" in refused("http://10.malo.com"))

server.terminate(); server.wait()

# --- pro-agent-server: varios proyectos ---
open(conf, "w").write(base + "plugin %s/build/libprojects.so\n" % here)
shop, blog = work + "/Mi Tienda", work + "/blog"; os.mkdir(shop); os.mkdir(blog)
source = work + "/origen"; subprocess.run("git init -q -b main %s && cd %s && echo hola > leeme && git add . && git -c user.name=a -c user.email=a@a commit -qm uno" % (source, source), shell=True, check=True)
fake = home + "/gitconfig"; open(fake, "w").write('[url "file://%s"]\n\tinsteadOf = https://github.com/ana/notas\n' % source); env["GIT_CONFIG_GLOBAL"] = fake
def hub(*args):
    global PORT
    PORT = free()
    p = subprocess.Popen([here + "/build/pro-agent-server", "--port", str(PORT), "--config", conf, "--projects", home + "/proyectos", *args], cwd=work, env=env, stdin=subprocess.DEVNULL, stdout=open(home + "/out", "w"), stderr=subprocess.STDOUT)
    for _ in range(100):
        try: socket.create_connection(("127.0.0.1", PORT), 0.2).close(); break
        except OSError: time.sleep(0.1)
    return p
def agents(): return subprocess.run(["pgrep", "-f", "pro-agent --hu[b]"], capture_output=True, text=True).stdout.split()
def settle(test, seconds=6):
    end = time.time() + seconds
    while time.time() < end:
        if test(): return True
        time.sleep(0.1)
    return False
server = hub(shop, blog); said = open(home + "/out").read(); check("pro-agent-server arranca y no enseña la clave", "--connect" in said and new not in said, said)
a = enter(100, 30); check("en el terminal sale la lista", a.wait("mi-tienda") and a.wait("blog") and a.text().count("parado") == 2 and not agents(), a.text())
a.type("\r"); check("enter abre el primero", a.wait("herramientas: read", 20) and "Mi Tienda" in a.text() and "proyectos: /projects o alt+p" in a.text(), a.text())
a.type("para la tienda\r"); check("y se habla con él", a.wait("eco: para la tienda"), a.text())
a.wait(lambda t: "esc cancela" not in t.split("eco: para la tienda")[-1], 5)
a.type("lento\r"); a.wait("¿Permitir bash?"); a.type("\x1bp"); check("alt+p vuelve a la lista, que dice cómo está", a.wait("pide permiso"), a.text())
_, headers, _ = ask("POST", "/login", "clave=%s\r\n" % new); cookie = {"Cookie": headers["Set-Cookie"].split(";")[0]}
check("un proyecto que no existe, lo dice", "No hay ningún proyecto" in ask("GET", "/p/nada/", None, cookie)[2])
status, _, text = ask("GET", "/p/blog/", None, cookie); check("la web lo arranca y espera", status == 503 and "Arrancando" in text, text)
check("y luego entra", settle(lambda: "app.js" in ask("GET", "/p/blog/", None, cookie)[2], 20)); check("cada proyecto, en su proceso", len(agents()) == 2)
vars_ = lambda pid: set(x.split(b"=")[0] for x in open("/proc/%s/environ" % pid, "rb").read().split(b"\0"))
check("la clave de dentro no se ve desde fuera", all(vars_(p) - vars_(server.pid) <= {b"PRO_AGENT_HUB", b"PWD", b"OLDPWD"} and not re.search(rb"[0-9a-f]{48}", open("/proc/%s/cmdline" % p, "rb").read()) for p in agents()), [vars_(p) - vars_(server.pid) for p in agents()])
a.type("\r"); check("se vuelve al primero donde estaba", a.wait("¿Permitir bash?"), a.text()); a.type("n"); a.wait(lambda t: "¿Permitir" not in t)
a.type("/projects\r"); check("/projects también vuelve", a.wait("quitar de la lista", 3) or a.wait("Añadir"), a.text())
# Tabuladores: tienda, parar, blog, parar, el campo.
for _ in range(4): a.type("\t")
a.type("ana/notas\r"); check("clona un repositorio", a.wait("notas") and settle(lambda: os.path.exists(home + "/proyectos/notas/leeme")) and a.wait(home + "/proyectos/notas"), a.text())
check("lo guardado sobrevive", settle(lambda: open(home + "/.pro-agent/projects").read().count("\n") == 3) and [r.split("\t")[2] for r in open(home + "/.pro-agent/projects").read().splitlines()] == ["on", "on", "off"], open(home + "/.pro-agent/projects").read())
a.close(); server.terminate(); server.wait(); check("al parar el servidor no queda ninguno", settle(lambda: not agents()))
server = hub(); check("al volver arrancan los que estaban", settle(lambda: len(agents()) == 2)); a = enter(100, 30); check("con su conversación", a.wait("en espera", 20), a.text())
a.type("\r"); check("y se sigue", a.wait("sesión recuperada") and "eco: para la tienda" in a.text(), a.text())
a.type("lento\r"); a.wait("¿Permitir bash?"); a.type("y"); a.wait("ejecutando bash"); a.type("\x1bp"); check("trabaja aunque no se mire", a.wait("trabajando"), a.text())
a.type("\t\r"); check("parar lo cierra, con lo que hacía", a.wait("quitar de la lista") and settle(lambda: len(agents()) == 1 and not subprocess.run(["pgrep", "-fx", "sleep 30"], capture_output=True).stdout), a.text())
_, headers, _ = ask("POST", "/login", "clave=%s\r\n" % new); cookie = {"Cookie": headers["Set-Cookie"].split(";")[0]}
text = ask("GET", "/p/mi-tienda/", None, cookie)[2]; check("y una página que quedó abierta no lo arranca", "está parado" in text and len(agents()) == 1, text)
a.type("\r"); check("quitar de la lista no borra nada", a.wait(lambda t: "mi-tienda" not in t) and os.path.isdir(shop), a.text())
os.kill(int(agents()[0]), 9); check("si uno se cae, lo dice y lo demás sigue", a.wait("se ha cerrado") and server.poll() is None, a.text()); a.close()
server.kill(); server.wait()

server.kill(); model.kill()
for folder in (home, away, work): shutil.rmtree(folder)
print("todo bien" if not failures else "%d fallo(s)" % failures); sys.exit(1 if failures else 0)
