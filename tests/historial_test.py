"""El plugin history de extremo a extremo: lo que se guarda, buscar, retomar y borrar, contra un modelo falso."""
import fcntl, json, os, pty, re, select, shutil, signal, sqlite3, struct, subprocess, sys, tempfile, termios, time

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
home, shop, blog = (os.path.realpath(tempfile.mkdtemp()) for _ in range(3))
os.mkdir(shop + "/mi"); shop += "/mi_tienda"; os.mkdir(shop)   # con "_", que en las sesiones es también la "/"
program, failures = here + "/build/pro-agent", 0

def check(name, ok, detail=""):
    global failures
    print(("ok   " if ok else "FALLO ") + name)
    if not ok: failures += 1; print(detail)

model_port, log = home + "/port", home + "/requests.log"
model = subprocess.Popen([sys.executable, "-I", here + "/tests/fake_stream_server.py", model_port, log], stderr=subprocess.DEVNULL)
for _ in range(50):
    if os.path.exists(model_port) and os.path.getsize(model_port): break
    time.sleep(0.1)
conf = home + "/test.conf"
def write(*names): open(conf, "w").write("".join("plugin %s/build/lib%s.so\n" % (here, p) for p in names) + "option llm_model fake\noption llm_base_url http://127.0.0.1:%s\noption tool_root .\n" % open(model_port).read())
base = ["llm_openai", "tool_read", "tool_bash", "commands", "welcome", "conversation", "prompt", "complete", "ask", "choose", "status", "usage", "permissions"]
env = {k: v for k, v in os.environ.items() if not k.startswith(("OPENAI_", "PRO_AGENT"))}
env.update(HOME=home, DEEPSEEK_API_KEY="test-key", TERM="xterm")

class Term:
    def __init__(self, folder, *args, columns=100, rows=40):
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            os.chdir(folder); time.sleep(0.2)
            for number in (signal.SIGINT, signal.SIGQUIT): signal.signal(number, signal.SIG_DFL)
            os.execve(program, ["pro-agent", "--config", conf, *args], env)
        self.H, self.raw, self.rows = rows, b"", {}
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
    def order(self, text):   # letra a letra: la lista de órdenes sale mientras se escribe
        for c in text: os.write(self.fd, c.encode()); time.sleep(0.02)
        time.sleep(0.2); self.type("\r"); self.read(0.3)
    def say(self, text): self.type(text + "\r"); return self.wait("eco: " + text) and self.wait(lambda t: "esc cancela" not in t.split("eco: " + text)[-1].split("╭")[0])
    def close(self):
        try: self.type("\x03")
        except OSError: pass
        for _ in range(60):
            self.read(0.05)
            if os.waitpid(self.pid, os.WNOHANG)[0]: return
        os.kill(self.pid, 9); os.waitpid(self.pid, 0)

def db(sql, *values):
    c = sqlite3.connect(home + "/.pro-agent/history.db"); out = c.execute(sql, values).fetchall(); c.close(); return out
def settle(test, seconds=8):
    end = time.time() + seconds
    while time.time() < end:
        if test(): return True
        time.sleep(0.1)
    return False
def files(folder): d = home + "/.pro-agent/sessions/" + folder.replace("/", "_"); return sorted(os.path.join(d, f) for f in os.listdir(d))

# --- Sin el plugin, y luego con él ---
write(*base); a = Term(shop); a.wait("herramientas:"); a.say("el camión rojo"); a.close()
check("sin el plugin no hay historial ni orden", not os.path.exists(home + "/.pro-agent/history.db"))
old = files(shop)[0]; os.utime(old, (time.time() - 86400,) * 2)
bad = home + "/.pro-agent/sessions/_antiguo_uno"; os.mkdir(bad); t = b"hola \xff fin"; open(bad + "/1700000000000.log", "wb").write(b"user %d\n%s\nassistant 2\nok\nusage 8\n10 100 7\n" % (len(t), t)); os.utime(bad + "/1700000000000.log", (1700000000,) * 2)
open(bad + "/1700000000001.log", "w").write("esto no es una sesión"); os.utime(bad + "/1700000000001.log", (1700000000,) * 2)
write(*base, "history")
a = Term(shop); check("al ponerlo mete las de antes y lo dice", a.wait("historial: 2 sesiones añadidas"), a.text())
check("con su contenido", db("SELECT title, input, output FROM session WHERE folder = '_antiguo_uno'") == [("hola � fin", 100, 7)] and db("SELECT count(*) FROM record WHERE text LIKE '%camión%'")[0][0] == 2, db("SELECT * FROM session"))
check("solo lo lee su dueño", all(os.stat(home + "/.pro-agent/" + f).st_mode & 0o77 == 0 for f in os.listdir(home + "/.pro-agent") if f.startswith("history")))

# --- Lo que se va guardando ---
secret = "sk-abcdefghij0123456789ABCDEFG"
a.say("clave " + secret); a.say("una zanahoria")
check("cada mensaje según se escribe", db("SELECT role, text FROM record ORDER BY id DESC LIMIT 2")[::-1] == [("user", "una zanahoria"), ("assistant", "eco: una zanahoria")], db("SELECT role, text FROM record"))
check("sin las claves", secret not in open(home + "/.pro-agent/history.db", "rb").read().decode(errors="ignore") + open(home + "/.pro-agent/history.db-wal", "rb").read().decode(errors="ignore") and db("SELECT count(*) FROM record WHERE text LIKE '%CLAVE-TAPADA%'")[0][0] == 2, db("SELECT text FROM record"))
row = db("SELECT path, input, output, bytes, file FROM session ORDER BY id DESC LIMIT 1")[0]
check("de qué carpeta es, lo gastado y cuánto mide", row[0] == shop and row[1] == 22 and row[2] == 10 and row[3] == os.path.getsize(row[4]), row)
a.type("lento\r"); a.wait("¿Permitir bash?"); a.type("n"); a.wait("fin"); check("las órdenes y lo que dieron", settle(lambda: db("SELECT role, name FROM record WHERE role IN ('call', 'tool')") == [("call", "bash"), ("tool", "")]), db("SELECT role, name, text FROM record"))

# --- Buscar ---
a.order("/history CAMION"); check("busca sin tildes ni mayúsculas, también en otras sesiones", a.wait("Dónde sale «CAMION»") and "«camión» rojo" in a.text(), a.text())
a.type("\r"); check("se puede seguir o ver", a.wait("Seguirla") and "Verla" in a.text() and "Borrarla…" in a.text(), a.text())
a.type("\x1b[B\r"); check("verla la enseña", a.wait("› el camión rojo") and "eco: el camión rojo" in a.text(), a.text())
a.order("/history no-sale-en-ninguna"); check("si no sale, lo dice", a.wait("No sale «no-sale-en-ninguna»"), a.text())
a.order('/history "raro* (AND'); check("lo que se escriba no rompe la búsqueda", a.wait("No sale «\"raro* (AND»"), a.text())
a.order("/history open"); check("una palabra que es una orden también se busca", a.wait("No sale «open»"), a.text())

# --- Retomar ---
a.order("/history"); check("las de este proyecto, la última arriba", a.wait("Sesiones de este proyecto") and a.text().index("clave [CLAVE-TAPADA]") < a.text().rindex("el camión rojo") and "antiguo" not in a.text(), a.text())
a.type("\r"); check("la de ahora no se puede borrar", a.wait("Es la de ahora") and "Borrarla" not in a.text(), a.text()); a.type("\x1b"); a.read(0.3)
number = db("SELECT id FROM session WHERE file = ?", old)[0][0]
a.order("/history resume %d" % number); check("se retoma otra", a.wait("sesión recuperada") and "zanahoria" not in a.text(), a.text())
a.say("sigo aquí"); sent = [m["content"] for m in json.loads(open(log).read().splitlines()[-1])["messages"] if m["role"] == "user"]
check("y el modelo la recuerda, sin la otra", "el camión rojo" in json.dumps(sent, ensure_ascii=False) and "zanahoria" not in json.dumps(sent), sent)
check("se añade a la misma", db("SELECT count(*) FROM session")[0][0] == 3 and db("SELECT count(*), max(text) FROM record WHERE session = ? AND role = 'user'", number)[0] == (2, "sigo aquí") and db("SELECT bytes FROM session WHERE id = ?", number)[0][0] == os.path.getsize(old), db("SELECT * FROM session"))
check("y el gasto sigue bien", db("SELECT input, output FROM session WHERE id = ?", number) == [(22, 10)], db("SELECT input, output FROM session"))

# --- Dos a la vez, y compactar ---
b = Term(blog); b.wait("herramientas:"); b.type("desde el blog\r"); a.type("desde la tienda\r"); b.wait("eco: desde el blog"); a.wait("eco: desde la tienda")
check("dos pro-agent a la vez", settle(lambda: db("SELECT count(*) FROM record WHERE text LIKE 'desde %'")[0][0] == 2), db("SELECT text FROM record"))
b.order("/history all"); check("las de todos, con su carpeta", b.wait("Sesiones de todos los proyectos") and shop in b.text() and "/antiguo/uno" in b.text(), b.text()); b.type("\x1b"); b.read(0.3)
b.order("/history open %d" % number); check("la de otro proyecto dice dónde seguirla", b.wait("abre pro-agent en " + shop) and "Seguirla" not in b.text(), b.text()); b.type("\x1b"); b.read(0.3)
b.order("/history resume %d" % number); check("y no se retoma aquí", b.wait("es de otro proyecto"), b.text())
b.order("/compact"); b.wait("conversación compactada"); b.say("tras compactar")
rows = db("SELECT title, input, output FROM session WHERE path = ? ORDER BY id", blog); check("al compactar no se cuenta dos veces", len(rows) == 2 and rows[1][0].startswith("(sigue) ") and rows[1][1] <= 22, rows)
b.order("/history usage"); check("lo gastado, por proyecto", b.wait("Últimos 30 días") and blog in b.text() and shop in b.text(), b.text()); b.close()

# --- Borrar ---
gone = db("SELECT id, file FROM session WHERE title LIKE 'clave%'")[0]
a.order("/history delete %d" % gone[0]); check("borrar pregunta", a.wait("No se puede deshacer") and "› No" in a.text(), a.text())
a.type("\x1b[B\r"); check("y la quita de todas partes", a.wait("Borrada:") and not os.path.exists(gone[1]) and settle(lambda: "zanahoria" not in open(home + "/.pro-agent/history.db", "rb").read().decode(errors="ignore")) and db("SELECT count(*) FROM search WHERE search MATCH 'zanahoria'")[0][0] == 0, a.text()); a.close()
r = subprocess.run([program, "--config", conf, "-p", "sin pantalla"], cwd=blog, env=env, capture_output=True, text=True, timeout=30); check("con -p también se apunta", r.returncode == 0 and db("SELECT count(*) FROM record WHERE text = 'sin pantalla'")[0][0] == 1, r.stderr)
n = db("SELECT count(*) FROM session")[0][0]; subprocess.run([program, "--config", conf, "--no-session", "-p", "secreta"], cwd=blog, env=env, capture_output=True, timeout=30); check("con --no-session, no", db("SELECT count(*) FROM session")[0][0] == n)

# --- Si se estropea ---
for f in os.listdir(home + "/.pro-agent"):
    if f.startswith("history"): os.remove(home + "/.pro-agent/" + f)
open(home + "/.pro-agent/history.db", "w").write("basura " * 500)
a = Term(blog); a.wait("herramientas:"); check("si la base está rota, avisa una vez y todo sigue", a.say("hola igual") and a.say("y otra") and 1 <= a.text().count("not a database") <= 2, a.text()); a.close()

model.kill()
for folder in (home, shop, blog): shutil.rmtree(folder)
print("todo bien" if not failures else "%d fallo(s)" % failures); sys.exit(1 if failures else 0)
