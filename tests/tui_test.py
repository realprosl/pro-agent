"""Prueba de extremo a extremo: teclea en pro-agent dentro de un pseudoterminal."""
import base64, fcntl, json, os, pty, re, select, shutil, signal, struct, subprocess, sys, tempfile, termios, time

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
work = tempfile.mkdtemp(); home = tempfile.mkdtemp()
W, H = 90, 30
failures = 0

class Screen:
    def __init__(self):
        self.rows = [[" "] * W for _ in range(H)]; self.r = self.c = 0; self.pending = b""
    def feed(self, data):
        self.pending += data
        try: s = self.pending.decode(); self.pending = b""
        except UnicodeDecodeError: return
        # Una secuencia de control partida entre dos lecturas espera a la siguiente.
        cut = re.search(r"\x1b(\[[?0-9;]*)?$", s)
        if cut: self.pending = s[cut.start():].encode(); s = s[:cut.start()]
        for m in re.finditer(r"\x1b\[([?0-9;]*)([A-Za-z])|(\r)|(\n)|([^\x1b\r\n])", s):
            if m.group(2) == "H":
                p = m.group(1).split(";")
                self.r = int(p[0] or 1) - 1; self.c = int(p[1]) - 1 if len(p) > 1 else 0
            elif m.group(2) == "J": self.rows = [[" "] * W for _ in range(H)]
            elif m.group(3): self.c = 0
            elif m.group(4): self.r += 1
            elif m.group(5) and self.r < H and self.c < W:
                self.rows[self.r][self.c] = m.group(5); self.c += 1
    def text(self): return "\n".join("".join(r).rstrip() for r in self.rows)

def check(name, ok, screen=None):
    global failures
    print(("ok   " if ok else "FALLO ") + name)
    if not ok:
        failures += 1
        if screen: print(screen.text())

server_port = os.path.join(home, "port"); log = os.path.join(home, "requests.log")
server = subprocess.Popen([sys.executable, "-I", os.path.join(here, "tests/fake_stream_server.py"), server_port, log])
for _ in range(50):
    if os.path.exists(server_port) and os.path.getsize(server_port): break
    time.sleep(0.1)
conf = os.path.join(home, "test.conf")
with open(conf, "w") as f:
    for p in ["llm_openai", "tool_read", "tool_write", "tool_edit", "tool_bash", "tool_grep", "tool_glob", "tool_agent", "tool_plugin", "commands", "welcome", "conversation", "prompt", "complete", "ask", "choose", "status", "usage", "agents", "models", "permissions", "skills", "attach", "voice"]:
        f.write("plugin %s/build/lib%s.so\n" % (here, p))
    f.write("option llm_model fake\noption llm_base_url http://127.0.0.1:%s\noption tool_root .\n" % open(server_port).read())

def start(*args, key="test-key", env=None):
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(work)
        for name in ["OPENAI_BASE_URL", "OPENAI_API_KEY", "OPENAI_MODEL"]: os.environ.pop(name, None)
        os.environ.update(HOME=home, DEEPSEEK_API_KEY=key, TERM="xterm")
        os.environ.update(env or {})
        for number in (signal.SIGINT, signal.SIGQUIT): signal.signal(number, signal.SIG_DFL)   # con "&" la prueba los hereda ignorados
        os.execv(os.path.join(here, "build/pro-agent"), ["pro-agent", "--config", conf, *args])
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", H, W, 0, 0))
    return pid, fd, Screen()

def wait(fd, screen, needle, seconds=10):
    end = time.time() + seconds
    while time.time() < end:
        r, _, _ = select.select([fd], [], [], 0.05)
        if r:
            try: screen.feed(os.read(fd, 65536))
            except OSError: break
        if needle(screen.text()) if callable(needle) else needle in screen.text():
            # El repintado puede llegar en varios trozos: se lee hasta que pare.
            while time.time() < end and select.select([fd], [], [], 0.03)[0]:
                try: screen.feed(os.read(fd, 65536))
                except OSError: break
            return True
    return needle(screen.text()) if callable(needle) else needle in screen.text()

def send(fd, s): os.write(fd, s.encode()); time.sleep(0.15)

pid, fd, s = start()
check("arranca", wait(fd, s, "herramientas: read, write, edit, bash"), s)
check("icono de prompt", wait(fd, s, "│ › "), s)
send(fd, "/he")
check("icono de comando", wait(fd, s, "│ » /he"), s)
send(fd, "\x7f\x7f\x7f")
wait(fd, s, "│ › ")
send(fd, "hola ñandú\r")
check("respuesta en streaming y UTF-8", wait(fd, s, "eco: hola ñandú"), s)
check("cuenta tokens", wait(fd, s, "↑11 ↓5 · ctx 11"), s)
check("modelo y carpeta en el borde del recuadro", re.search(r"╭─ fake ─+ " + re.escape(os.path.realpath(work)) + " ─╮", s.text()), s)
check("sin datos no hay suscripción", "▰" not in s.text(), s)
send(fd, "crea\r")
check("pide permiso para write", wait(fd, s, "¿Permitir write?"), s)
check("icono de fichero", "│ ✎ ¿Permitir" in s.text(), s)
check("no escribe antes del sí", not os.path.exists(os.path.join(work, "sub/hola.py")))
check("write se ve como líneas añadidas", "+ def f():" in s.text() and '{"path"' not in s.text(), s)
send(fd, "y")
check("pide permiso para edit", wait(fd, s, "¿Permitir edit?"), s)
check("edit se ve como un diff", '- "ñ"' in s.text() and "+ 42" in s.text(), s)
send(fd, "a")
check("pide permiso para bash", wait(fd, s, "¿Permitir bash?"), s)
check("icono de terminal", "│ $ ¿Permitir" in s.text(), s)
check("la orden se ve sin JSON", "$ echo salida-de-bash" in s.text() and '"command"' not in s.text(), s)
send(fd, "y")
check("respuesta final tras las herramientas", wait(fd, s, "Listo: creado y editado."), s)
check("salida y código de bash", "salida-de-bash" in s.text() and "código de salida 3" in s.text(), s)
content = open(os.path.join(work, "sub/hola.py")).read()
check("write + edit", content == "def f():\n    return 42\n")
check("conserva la indentación", "    return 42" in s.text(), s)
send(fd, "fuera\r")
check("read no sale de la raíz", wait(fd, s, "ruta fuera de"), s)
wait(fd, s, "no se pudo")
send(fd, "lento\r")
wait(fd, s, "¿Permitir bash?"); send(fd, "y")
check("muestra que está ejecutando", wait(fd, s, "ejecutando bash"), s)
send(fd, "en cola\r")
check("encola mientras trabaja", wait(fd, s, "1 en cola"), s)
time.sleep(0.3)
send(fd, "\x1b")
check("esc cancela", wait(fd, s, "cancelado"), s)
check("devuelve la cola al editor", wait(fd, s, "en cola"), s)
time.sleep(0.5)
left = subprocess.run(["pgrep", "-fx", "sleep 30"], capture_output=True, text=True).stdout.split()
check("no quedan procesos huérfanos", not left)
send(fd, "\x15")
send(fd, "después\r")
check("sigue funcionando tras cancelar", wait(fd, s, "eco: después"), s)
time.sleep(1.0)
wait(fd, s, "eco: después")
send(fd, "/compact\r")
check("compacta", wait(fd, s, "conversación compactada"), s)
send(fd, "\x03")
os.waitpid(pid, 0)

pid, fd, s = start("--continue")
check("recupera la sesión", wait(fd, s, "sesión recuperada") and "RESUMEN" in s.text(), s)
send(fd, "otra\r")
check("continúa la sesión", wait(fd, s, "eco: otra"), s); time.sleep(1.0)
send(fd, "sub-codex\r"); wait(fd, s, "eco: sub-codex")
check("suscripción: la de ChatGPT", wait(fd, s, "7d ▰▰▰▰ 92% 3d4h") and re.search(r"↑\S+ ↓\S+ · ctx 11 +5h ▰▰▱▱ 42% 2h1[01]m  7d", s.text()), s); time.sleep(1.0)
send(fd, "sub-claude\r"); wait(fd, s, "eco: sub-claude")
check("suscripción: la de Claude", wait(fd, s, "5h ▱▱▱▱ 2%") and "77%" in s.text(), s); time.sleep(1.0)
before = re.search(r"↑(\S+) ↓(\S+)", s.text()).groups()
send(fd, "/quit\r")
os.waitpid(pid, 0)

pid, fd, s = start("--continue"); wait(fd, s, "sesión recuperada")
check("--continue recupera lo gastado", "↑%s ↓%s" % before in s.text() and int(before[0]) > 33, s)
check("y no se lo manda al modelo", not any(m["role"] not in ("system", "user", "assistant", "tool") for l in open(log) for m in json.loads(l)["messages"]))
send(fd, "/new\r")
check("/new empieza de cero", wait(fd, s, "↑0 ↓0"), s)
send(fd, "\x03"); os.waitpid(pid, 0)

pid, fd, s = start(key="mala")
wait(fd, s, "herramientas:")
send(fd, "hola\r")
check("error de la API visible", wait(fd, s, "bad key"), s)
check("un 401 no se reintenta", "reintento" not in s.text(), s)
send(fd, "\x03"); os.waitpid(pid, 0)

url = "http://127.0.0.1:%s/" % open(server_port).read()
pid, fd, s = start(key="clave-de-otro", env={"OPENAI_BASE_URL": url, "OPENAI_API_KEY": "test-key", "OPENAI_MODEL": "modelo-env"})
check("URL, clave y modelo por variables de entorno", wait(fd, s, "modelo-env"), s)
send(fd, "por entorno\r")
check("responde con la configuración del entorno", wait(fd, s, "eco: por entorno"), s)
send(fd, "\x03"); os.waitpid(pid, 0)
check("envía el modelo del entorno", '"model": "modelo-env"' in open(log).read())

# DEEPSEEK_API_KEY es válida para el servidor falso: si se colara, respondería.
pid, fd, s = start(env={"OPENAI_BASE_URL": url, "OPENAI_MODEL": "local"})
wait(fd, s, "herramientas:")
send(fd, "hola\r")
check("no manda la clave de DeepSeek a otra URL", wait(fd, s, "bad key"), s)
send(fd, "\x03"); os.waitpid(pid, 0)

# Robustez: cada caso reproduce un fallo que cortaba o estropeaba la sesión.
def requests(user):
    """Las peticiones cuyo último mensaje del usuario es `user`."""
    out = []
    for line in open(log):
        messages = json.loads(line)["messages"]
        if [m["content"] for m in messages if m["role"] == "user"][-1:] == [user]: out.append(messages)
    return out
def results(user):
    """Los resultados que lleva ese turno (no los de los anteriores)."""
    sent = (requests(user) or [[]])[-1]; own = max([i for i, m in enumerate(sent) if m["role"] == "user"] or [0])
    return ["", ""] + [m["content"] for m in sent[own:] if m["role"] == "tool"]
def valid(text):
    try: json.loads(text); return True
    except ValueError: return False
def close(pid, fd):
    """Sale con ctrl+c; si no responde, lo mata para que la prueba no se quede colgada."""
    send(fd, "\x03")
    end = time.time() + 5
    while time.time() < end:
        if os.waitpid(pid, os.WNOHANG)[0]: return
        # Una terminal sigue leyendo: si no, la salida se queda esperando a que quepa lo último que pintó.
        if select.select([fd], [], [], 0.1)[0]:
            try: os.read(fd, 65536)
            except OSError: time.sleep(0.1)
    check("sale con ctrl+c", False)
    os.kill(pid, signal.SIGKILL); os.waitpid(pid, 0)

with open(os.path.join(work, "min.js"), "w") as f: f.write("cabecera\n" + "ñ" * 30000 + "\nfin-del-fichero")
with open(os.path.join(work, "corto.txt"), "w") as f: f.write("texto-corto")
pid, fd, s = start()
wait(fd, s, "herramientas:")
send(fd, "minificado\r")
check("lee un fichero con una línea enorme", wait(fd, s, "leído"), s)
first, middle, end = results("minificado")[-3:] if len(results("minificado")) >= 5 else ("", "", "")
check("recorta la línea enorme y pasa a la siguiente", "cabecera" in first and "línea 2 recortada" in middle and "fin-del-fichero" in end)
check("lo leído llega entero, sin perder el principio", middle.startswith("ñ"))

send(fd, "binario\r")
wait(fd, s, "¿Permitir bash?"); send(fd, "y")
check("la salida binaria o recortada no rompe la sesión", wait(fd, s, "bytes bien"), s)

send(fd, "clave\r")
wait(fd, s, "¿Permitir bash?"); send(fd, "y")
check("bash no ve la clave de la API", wait(fd, s, "vista") and "clave=[] casa=[/" in results("clave")[-1], s)

send(fd, "satura\r")
check("avisa de que reintenta", wait(fd, s, "reintento"), s)
check("reintenta cuando el servidor está saturado", wait(fd, s, "eco: satura", 15), s)
send(fd, "corte\r")
check("reintenta una respuesta que se cae a medias", wait(fd, s, "eco: corte", 15), s)
check("no deja en pantalla el intento cortado", "primer-intento" not in s.text(), s)

send(fd, "caida\r")
wait(fd, s, "reintento")
send(fd, "no me pierdas\r")
wait(fd, s, "1 en cola")
check("tras varios intentos enseña el error", wait(fd, s, "error: ", 20) and "servidor saturado" in s.text(), s)
check("un error no borra lo que estaba en cola", wait(fd, s, "│ › no me pierdas"), s)
send(fd, "\x15")
send(fd, "caida\r")
wait(fd, s, "reintento")
before = len(requests("caida"))
send(fd, "\x1b"); wait(fd, s, "cancelado"); time.sleep(1.5)
check("esc cancela la espera de un reintento", len(requests("caida")) == before, s)

send(fd, "limite\r")
check("avisa de una respuesta cortada por tokens", wait(fd, s, "límite de tokens"), s)
send(fd, "limite-orden\r")
check("no pregunta por una llamada a medias", wait(fd, s, "enterado") and not os.path.exists(os.path.join(work, "cortado.txt")), s)
done = results("limite-orden")
check("ejecuta las completas y devuelve el error de la cortada", "texto-corto" in done[-2] and "incompleta" in done[-1])
calls = [c for m in requests("limite-orden")[-1] for c in m.get("tool_calls", [])]
check("no reenvía argumentos con JSON a medias", all(valid(c["function"]["arguments"]) for c in calls))
send(fd, "resumen largo\r")
wait(fd, s, "eco: resumen largo"); time.sleep(1.0)
send(fd, "/compact\r")
check("no compacta con un resumen cortado", wait(fd, s, "el resumen se cortó") and "eco: resumen largo" in s.text(), s)
close(pid, fd)

# Skills: todo lo hace el plugin; el núcleo solo le pasa la orden y junta el prompt.
def put(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f: f.write(text)
def last_request():
    with open(log) as f: return json.loads(f.read().splitlines()[-1])
def tools(): return [t["function"]["name"] for t in last_request().get("tools", [])]
def system(): return last_request()["messages"][0]["content"]
repo = os.path.join(home, "repo")
put(repo + "/skills/saludo/SKILL.md", "---\nname: saludo\ndescription: >\n  Saluda con estilo. Úsala cuando: pidan\n  un saludo.\nmetadata:\n  autor: x\n---\n# Pasos\nDi ole.\n")
put(repo + "/skills/saludo/references/extra.md", "texto-extra")
put(repo + "/skills/saludo/scripts/hazlo.sh", "echo hecho")
put(repo + "/skills/otra/SKILL.md", "---\nname: otra\ndescription: Usa esto cuando: haga falta\n---\nnada")
put(repo + "/skills/enlace/SKILL.md", "---\nname: enlace\ndescription: lleva un enlace\n---\nnada")
os.symlink("/etc/passwd", repo + "/skills/enlace/clave")
put(repo + "/skills/rota/SKILL.md", "---\nname: rota\n---\nsin descripción")
for args in (["init", "-q"], ["add", "-A"], ["-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "x"]): subprocess.run(["git", "-C", repo, *args], check=True)
# Un git que se queda esperando si la dirección lleva "lento".
put(home + "/bin/git", "#!/bin/sh\ncase \"$*\" in *lento*) sleep 31;; esac\nexec %s \"$@\"\n" % shutil.which("git"))
os.chmod(home + "/bin/git", 0o755)
installed = os.path.join(home, ".pro-agent/skills")

pid, fd, s = start(env={"PATH": home + "/bin:" + os.environ["PATH"], "WAYLAND_DISPLAY": "x"})
wait(fd, s, "herramientas:")
send(fd, "sin skills\r"); wait(fd, s, "eco: sin skills"); time.sleep(1.0)
check("sin skills no hay herramienta ni lista", "skill" not in tools() and "Skills:" not in system())
send(fd, "/skill install file://%s\r" % repo)
check("con varias skills, las enseña y no instala nada", wait(fd, s, "Hay 3 skills") and not os.path.exists(installed + "/saludo"), s)
send(fd, "/skill install file://%s saludo\r" % repo)
check("instala una skill de un repositorio", wait(fd, s, "Instalada saludo"), s)
check("avisa de que lleva código", wait(fd, s, "Lleva código: scripts/hazlo.sh"), s)
check("la copia entera", os.path.exists(installed + "/saludo/references/extra.md"))
check("no deja la descarga", not os.listdir(os.path.join(home, ".pro-agent/tmp")))
send(fd, "/skill install file://%s enlace\r" % repo)
check("rechaza skills con enlaces simbólicos", wait(fd, s, "enlaces simbólicos") and not os.path.exists(installed + "/enlace"), s)
send(fd, "usa-skill\r")
check("el modelo usa la skill sin pedir permiso", wait(fd, s, "skill usada"), s)
check("la lista va en el prompt, con la descripción entera", "- saludo: Saluda con estilo. Úsala cuando: pidan un saludo." in system() and "skill" in tools())
body, extra, outside = results("usa-skill")[-3:]
check("carga las instrucciones y dice qué ficheros hay", "Di ole." in body and "references/extra.md" in body and "description" not in body)
check("lee los ficheros de la skill y no sale de ella", "texto-extra" in extra and "fuera de" in outside)
check("la vista de la skill es la de su plugin", "skill saludo · references/extra.md" in s.text(), s)
time.sleep(1.0)
send(fd, "/skill saludo a Ana\r")
check("/skill nombre la pide al modelo", wait(fd, s, "eco: Usa la skill saludo: a Ana"), s); time.sleep(1.0)
put(work + "/.agents/skills/saludo/SKILL.md", "---\nname: saludo\ndescription: la del proyecto\n---\nx")
send(fd, "/skill\r")
check("la del proyecto manda sobre la del usuario", wait(fd, s, "la del proyecto") and "tapada" in s.text(), s)
shutil.rmtree(work + "/.agents")
send(fd, "/skill install file:///no/existe\r")
check("explica que no se pudo descargar", wait(fd, s, "no se ha podido descargar"), s)
send(fd, "/skill install file:///lento\r")
check("enseña que está descargando", wait(fd, s, "ejecutando /skill"), s)
send(fd, "\x1b"); check("esc cancela la descarga", wait(fd, s, "cancelado"), s); time.sleep(0.5)
check("y no deja procesos", not subprocess.run(["pgrep", "-fx", "sleep 31"], capture_output=True, text=True).stdout.split())
send(fd, "/skill remove ../skills\r")
check("no borra fuera de su carpeta", wait(fd, s, "uso: /skill remove") and os.path.exists(installed + "/saludo"), s)
send(fd, "/skill remove saludo\r")
check("quita la skill", wait(fd, s, "Quitada saludo") and not os.path.exists(installed + "/saludo"), s)
send(fd, "/skill install %s/skills/otra\r" % repo)
check("instala desde una carpeta", wait(fd, s, "Instalada otra"), s)

# Pegar y adjuntar.
def paste(text): send(fd, "\x1b[200~" + text + "\x1b[201~")
def content(user):
    """Lo último que se envió del usuario: (texto, imágenes)."""
    got = [m for m in last_request()["messages"] if m["role"] == "user"][-1]["content"]
    if isinstance(got, str): return got, []
    return got[0]["text"], [p["image_url"]["url"] for p in got[1:]]
png = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")
url = "data:image/png;base64," + base64.b64encode(png).decode()
with open(work + "/una foto.png", "wb") as f: f.write(png)
put(work + "/notas.md", "contenido de las notas")
with open(work + "/raro.bin", "wb") as f: f.write(b"\x00\xff\x01")
paste("dictado largo\r\nsegunda línea\n"); time.sleep(0.3)
check("pegar varias líneas no envía nada", wait(fd, s, "│ › segunda línea") and "eco: dictado" not in s.text(), s)
send(fd, "\r")
check("y se mandan juntas", wait(fd, s, "eco: dictado largo") and content("")[0] == "dictado largo\nsegunda línea", s); time.sleep(1.0)
paste(work.replace(" ", "\\ ") + "/una\\ foto.png")
check("una imagen soltada en la ventana se adjunta", wait(fd, s, "▣ una foto.png"), s)
send(fd, "qué es\r"); wait(fd, s, "eco: qué es")
check("y llega al modelo", content("") == ("qué es", [url])); time.sleep(1.0)
check("no deja el cuerpo de la petición en el disco", not [n for n in os.listdir(home + "/.pro-agent/tmp") if n.startswith("body")])
paste("file://" + work + "/una%20foto.png"); send(fd, "\x18"); time.sleep(0.3)
check("ctrl+x la quita", "ctrl+x quita" not in s.text() or wait(fd, s, "escribe una petición"), s)
send(fd, "mira @notas.md, y avisa a @ana\r"); wait(fd, s, "eco: mira @notas.md")
check("@ruta adjunta el archivo y lo demás es texto", content("")[0] == '<archivo nombre="notas.md">\ncontenido de las notas\n\n</archivo>\n\nmira @notas.md, y avisa a @ana' and content("")[1] == []); time.sleep(1.0)
paste(work + "/notas.md")
check("soltar un archivo lo escribe como @ruta", wait(fd, s, "│ › @notas.md"), s); send(fd, "\x15")
send(fd, "/attach raro.bin\r"); wait(fd, s, "▣ raro.bin"); send(fd, "\r"); wait(fd, s, "eco: Mira lo adjunto.")
check("de un binario solo va la ruta", "archivo binario de 3 bytes en " in content("")[0]); time.sleep(1.0)
paste("\n".join("línea %d" % i for i in range(40)))
check("un texto enorme va como adjunto", wait(fd, s, "▣ texto pegado (40 líneas)"), s)
send(fd, "resume\r"); wait(fd, s, "eco: resume")
check("y entero", "línea 0\n" in content("")[0] and "línea 39" in content("")[0]); time.sleep(1.0)
# El portapapeles: ctrl+v con un wl-paste de mentira.
put(home + "/bin/wl-paste", "#!/bin/sh\ncase \"$1\" in --list-types) cat %s/types;; --type) cat %s/img;; *) printf 'texto dictado';; esac\n" % (home, home))
os.chmod(home + "/bin/wl-paste", 0o755)
put(home + "/types", "text/plain\nimage/png\n"); shutil.copyfile(work + "/una foto.png", home + "/img")
send(fd, "\x16")
check("ctrl+v pega una imagen del portapapeles", wait(fd, s, "▣ captura"), s)
send(fd, "en cola no\r"); wait(fd, s, "eco: en cola no"); check("que llega al modelo", content("")[1] == [url]); time.sleep(1.0)
put(home + "/types", "text/plain\n"); send(fd, "\x16")
check("o el texto, si no hay imagen", wait(fd, s, "│ › texto dictado"), s); send(fd, "\x15")
send(fd, "/model ciego\r"); wait(fd, s, "modelo: ciego"); send(fd, "hola ciego\r")
check("si el modelo no admite imágenes, avisa y sigue sin ellas", wait(fd, s, "eco: hola ciego", 15) and "rechazado el mensaje con imágenes" in s.text(), s)
check("diciéndole al modelo lo que falta", "sin enviar: el modelo no admite imágenes" in json.dumps(last_request(), ensure_ascii=False)); time.sleep(1.0)
send(fd, "/model fake\r"); wait(fd, s, "modelo: fake")
send(fd, "lento\r"); wait(fd, s, "¿Permitir bash?")
check("la llamada sale una vez al pedir permiso", s.text().count("$ sleep 30 &") == 1, s)
paste("y\n"); time.sleep(0.5)
check("pegar no contesta al permiso", "¿Permitir bash?" in s.text(), s)
send(fd, "\x1b"); wait(fd, s, "cancelado")
check("y la cancelada queda en la conversación", s.text().count("$ sleep 30 &") == 1, s)
send(fd, "markdown\r"); wait(fd, s, "x = '**no**'")
check("interpreta Markdown", "Un texto con negrita, código y 2*3*4." in s.text() and "• uno" in s.text() and "# Título" not in s.text() and "```" not in s.text(), s); time.sleep(1.0)

# Plugins en caliente.
hola = os.environ.get("HOLA")
if hola:
    path = os.path.join(home, "hola.so"); shutil.copyfile(hola + "/hola1.so", path)
    send(fd, "/plugin load %s\r" % path)
    check("carga un plugin en marcha", wait(fd, s, "hola: cargado"), s)
    send(fd, "di hola\r")
    check("el modelo lo usa al momento", wait(fd, s, "hola, versión 1") and wait(fd, s, "saludado"), s)
    check("un plugin sin vista enseña la llamada tal cual", "hola {}" in s.text(), s)
    check("su trozo llega al prompt", "Trozo de hola, versión 1." in system()); time.sleep(1.0)
    shutil.copyfile(hola + "/hola2.so", path)   # recompilado encima mientras está cargado
    send(fd, "/plugin reload hola\r")
    check("lo recarga", wait(fd, s, "hola: recargado"), s)
    send(fd, "di hola otra vez\r")
    check("con el código nuevo", wait(fd, s, "hola, versión 2"), s)
    check("y el prompt nuevo", "versión 2." in system() and "versión 1." not in system()); time.sleep(1.0)
    send(fd, "/plugin load %s\r" % path)
    check("no carga dos veces el mismo", wait(fd, s, "ya está cargado"), s)
    send(fd, "/plugin unload hola\r"); wait(fd, s, "hola: descargado")
    send(fd, "adiós\r"); wait(fd, s, "eco: adiós"); time.sleep(1.0)
    check("lo descarga", "hola" not in tools() and "Trozo de hola" not in system())
    send(fd, "/plugin load %s/build/libllm_openai.so --replace\r" % here)
    check("cambia el plugin del modelo en marcha", wait(fd, s, "llm-openai: cargado"), s)
    send(fd, "sigue\r"); check("y la conversación sigue", wait(fd, s, "eco: sigue"), s); time.sleep(1.0)
send(fd, "/plugin unload llm-openai\r")
check("se puede quedar sin modelo, y se ve", wait(fd, s, "sin modelo"), s)
send(fd, "/plugin load %s\r" % conf)
check("un fichero que no es un plugin no rompe nada", wait(fd, s, "dlopen"), s)
close(pid, fd)

# Buscar, permisos por orden, salidas largas y ganchos.
def idle():
    """Espera a que el agente quede libre: con él ocupado, las órdenes se rechazan."""
    end = time.time() + 10
    while time.time() < end:
        wait(fd, s, "\0", 0.15)
        # La línea de estado, no la del inicio. Con la barra abierta puede haber cajas en cualquier línea.
        if not re.search("(?<!envía )· esc cancela", s.text()): return
def clear():
    """Limpia, y comprueba que lo ha hecho: «guion acabado» se ve un poco antes de que el agente quede libre,
    y con una orden rechazada la espera siguiente encontraría el texto de la petición anterior."""
    end = time.time() + 20
    while time.time() < end:
        idle(); send(fd, "/clear\r"); limit = time.time() + 3
        while time.time() < limit:
            wait(fd, s, "\0", 0.1)
            if "guion acabado" not in s.text() and "/clear" not in s.text(): idle(); return
def script(*steps): return "guion " + json.dumps(steps, ensure_ascii=False)
def ask(text, seconds=10):
    """Envía un guion y espera a que acabe; devuelve los resultados de sus herramientas."""
    send(fd, text + "\r")
    found = wait(fd, s, "guion acabado", seconds)
    out = ["", ""] + results(text)[-len(json.loads(text[6:])):] if found else []
    if found: clear()
    return out
put(work + "/src/a.ts", "const aguja = 1;\n" + "x" * 900 + " aguja\n")
put(work + "/src/hondo/b.tsx", "Aguja aparte\n"); put(work + "/.env", "CLAVE=aguja\n"); put(work + "/-raro.txt", "aguja con guion\n")
put(work + "/node_modules/x.ts", "aguja\n")
searches = [["grep", {"pattern": "aguja"}], ["grep", {"pattern": "aguja", "include": "*.ts", "files_only": True, "path": "src"}], ["grep", {"pattern": "nada-de-nada"}],
            ["grep", {"pattern": "'; touch colado; '"}], ["grep", {"pattern": "("}], ["grep", {"pattern": "root", "path": "/etc/passwd"}], ["grep", {"pattern": "AGUJA", "ignore_case": True, "path": "src/hondo"}],
            ["glob", {"pattern": "*.{ts,tsx}"}], ["glob", {"pattern": "src/*.ts"}], ["glob", {"pattern": "*.tsx", "path": "src"}], ["glob", {"pattern": "'; touch colado; '"}], ["glob", {"pattern": "*", "path": "/etc"}]]
deny = os.path.join(home, "deny.conf")
with open(conf) as f: base = f.read()
with open(deny, "w") as f: f.write(base + "deny read(.env)\ndeny bash(rm:*)\nask bash(git push:*)\n")
bare = os.path.join(home, "sin_rg"); os.makedirs(bare)
for folder in os.environ["PATH"].split(":"):
    for name in (os.listdir(folder) if os.path.isdir(folder) else []):
        if name != "rg" and not os.path.lexists(bare + "/" + name): os.symlink(folder + "/" + name, bare + "/" + name)
for label, path in (("rg", os.environ["PATH"]), ("grep", bare)):
    if label == "rg" and not shutil.which("rg"): continue
    pid, fd, s = start(env={"PATH": path}); wait(fd, s, "herramientas:")
    r = ask(script(*searches), 30) or [""] * 14
    r = r[2:]
    check("grep busca en todo el proyecto (%s)" % label, "src/a.ts:1:const aguja = 1;" in r[0] and "./" not in r[0] and "-raro.txt" in r[0] and ("node_modules" not in r[0] or label == "rg"), s)
    check("y recorta las líneas enormes (%s)" % label, max(map(len, r[0].split("\n"))) <= 400)
    check("grep con filtro y solo nombres (%s)" % label, r[1].strip() == "src/a.ts")
    check("grep sin resultados lo dice (%s)" % label, "(sin resultados)" in r[2])
    check("un patrón no puede ejecutar nada (%s)" % label, not os.path.exists(work + "/colado") and not os.path.exists(work + "/src/colado"))
    check("grep explica una expresión mal escrita (%s)" % label, "error" in r[4].lower() or "unmatched" in r[4].lower())
    check("grep y glob no salen de la raíz (%s)" % label, "fuera de" in r[5] and "fuera de" in r[11])
    check("grep sin distinguir mayúsculas (%s)" % label, "src/hondo/b.tsx:1:Aguja aparte" in r[6])
    check("glob por nombre, con carpetas y alternativas (%s)" % label, "src/a.ts\nsrc/hondo/b.tsx" in r[7] and r[8].strip() == "src/a.ts" and r[9].strip() == "src/hondo/b.tsx", s)
    close(pid, fd)

conf = deny
pid, fd, s = start(); wait(fd, s, "herramientas:")
r = ask(script(["read", {"path": ".env"}], ["grep", {"pattern": "aguja"}], ["grep", {"pattern": "aguja", "path": ".env"}], ["bash", {"command": "echo a && sudo rm -rf src"}]))[2:]
check("deny read impide leerlo, también con grep", "no permitido" in r[0] and "src/a.ts" in r[1] and "CLAVE" not in r[1] and "no permitido" in r[2], s)
check("deny bash vale dentro de una orden compuesta", "no permitido: lo prohíbe la regla deny bash(rm:*)" in r[3] and os.path.exists(work + "/src/a.ts"))
touch = lambda name: script(["bash", {"command": "touch %s 2>&1 | head -5" % name}])
send(fd, touch("uno.txt") + "\r")
check("el permiso dice qué regla se guardaría", wait(fd, s, "→ bash(touch:*)"), s)
send(fd, "a"); check("y la cumple en la sesión", wait(fd, s, "guion acabado") and os.path.exists(work + "/uno.txt"), s); idle()
check("la siguiente parecida no pregunta", ask(touch("dos.txt")) != [] and os.path.exists(work + "/dos.txt"), s)
send(fd, script(["bash", {"command": "touch tres.txt > fuera.txt"}]) + "\r")
check("lo que no se puede comprobar no se recuerda", wait(fd, s, "¿Permitir bash?") and "siempre" not in s.text() and "no se puede comprobar" in s.text(), s)
send(fd, "a"); time.sleep(0.4); check("ni con la tecla", not os.path.exists(work + "/tres.txt"), s)
send(fd, "n"); wait(fd, s, "guion acabado"); clear()
send(fd, script(["bash", {"command": "git push origin main"}]) + "\r")
check("una regla ask pregunta y dice por qué", wait(fd, s, "lo pide la regla ask bash(git push:*)"), s)
send(fd, "n"); wait(fd, s, "guion acabado"); clear()
send(fd, script(["write", {"path": ".git/hooks/x", "content": "x"}]) + "\r")
check("escribir en .git siempre pregunta", wait(fd, s, "ficheros internos de git"), s)
send(fd, "n"); wait(fd, s, "guion acabado"); clear()
send(fd, script(["bash", {"command": "mkdir carpeta"}]) + "\r"); wait(fd, s, "¿Permitir bash?"); send(fd, "p"); wait(fd, s, "guion acabado"); idle()
send(fd, "/permissions\r"); check("/permissions las enseña", wait(fd, s, "allow bash(mkdir:*)") and "deny read(.env)" in s.text(), s)
close(pid, fd)
pid, fd, s = start(); wait(fd, s, "herramientas:")
check("las del proyecto siguen otro día", ask(script(["bash", {"command": "mkdir carpeta2"}])) != [] and os.path.isdir(work + "/carpeta2"), s)
send(fd, "/permissions remove bash(mkdir:*)\r"); wait(fd, s, "Quitada")
send(fd, script(["bash", {"command": "mkdir carpeta3"}]) + "\r"); check("hasta que se quitan", wait(fd, s, "¿Permitir bash?"), s)
send(fd, "n"); wait(fd, s, "guion acabado"); idle(); close(pid, fd)

conf = os.path.join(home, "test.conf")
pid, fd, s = start("--allow", "bash(seq:*)"); wait(fd, s, "herramientas:")
r = ask(script(["bash", {"command": "seq 1 20000"}]))[2:]
saved = re.search(r"en (/\S+\.txt)", r[0]) if r else None
check("una salida larga se guarda entera", saved and open(saved.group(1)).read() == "".join("%d\n" % i for i in range(1, 20001)), s)
check("y el modelo ve el principio y el final", r and r[0].startswith("1\n2\n") and r[0].endswith("20000\n") and len(r[0]) < 30000)
r = ask(script(["read", {"path": saved.group(1), "offset": 10000, "limit": 2}], ["grep", {"pattern": "^12345$", "path": saved.group(1)}], ["read", {"path": saved.group(1) + "/../../../.env"}]))[2:] if saved else [""] * 3
check("puede leerla y buscar en ella, y nada más de ahí fuera", r[0].startswith("10000\n10001\n") and "12345:12345" in r[1] and "error" in r[2], s)
if hola:
    send(fd, "/plugin load %s/gancho.so\r" % hola); wait(fd, s, "gancho: cargado")
    put(work + "/secreto.txt", "la contraseña es 1234"); put(work + "/corto.txt", "texto-corto")
    r = ask(script(["read", {"path": "prohibido.txt"}], ["read", {"path": "averiado.txt"}], ["read", {"path": "corto.txt"}], ["read", {"path": "secreto.txt"}]))[2:]
    check("gancho tool.check: impide", "no permitido: no se toca lo prohibido" in r[0], s)
    check("uno que falla también impide", "no permitido: falló un gancho" in r[1])
    check("y puede cambiar los argumentos", "contenido de las notas" in r[2])
    check("gancho tool.result: cambia lo que ve el modelo", r[3].strip() == "la ******** es 1234")
    check("gancho prompt.system", "Firmado por el gancho." in system())
    send(fd, "/compact\r"); wait(fd, s, "conversación compactada")
    check("gancho session.compact", "Conserva los nombres" in last_request()["messages"][-1]["content"])
close(pid, fd)

# Compactación automática. "lleno" cuenta los tokens de verdad.
put(work + "/gordo.txt", "\n".join("línea %d %s" % (i, "y" * 80) for i in range(90)))
small = os.path.join(home, "small.conf")
with open(small, "w") as f: f.write(base + "option llm_context 10000\n")
conf = small
pid, fd, s = start("--model", "lleno"); wait(fd, s, "herramientas:")
send(fd, "haz un largo-trabajo con gordo.txt\r")
check("compacta solo a mitad del trabajo y lo termina", wait(fd, s, "trabajo terminado", 25), s)
sent = [json.loads(l) for l in open(log) if json.loads(l)["model"] == "lleno"]
size = lambda q: len(json.dumps(q, ensure_ascii=False).encode()) // 3
check("sin pasarse nunca del contexto", max(map(size, sent)) < 10000)
after = [q["messages"] for q in sent if "Resumen de la conversación anterior" in json.dumps(q, ensure_ascii=False)]
check("conserva los últimos turnos y la petición literal", after and "La petición en curso, literal:\nhaz un largo-trabajo" in after[0][1]["content"] and any(m["role"] == "tool" for m in after[0]), s)
summaries = [q for q in sent if "Resume esta" in str(q["messages"][-1]["content"])]
check("al resumir manda las mismas herramientas (por la caché)", summaries and all(q["tools"] == sent[0]["tools"] for q in summaries))
check("la pantalla no se borra", "conversación compactada" in s.text() or "trabajo terminado" in s.text()); close(pid, fd)
pid, fd, s = start("--model", "mudo"); wait(fd, s, "herramientas:")
send(fd, "haz un largo-trabajo con gordo.txt\r")
check("si no consigue resumir, sigue y deja de intentarlo a la tercera", wait(fd, s, "trabajo terminado", 25), s)
tries = [l for l in open(log) if json.loads(l)["model"] == "mudo" and "Resume esta" in json.loads(l)["messages"][-1]["content"]]
check("lo intenta tres veces", len(tries) == 3); close(pid, fd)
conf = os.path.join(home, "test.conf")
pid, fd, s = start("--model", "estrecho"); wait(fd, s, "herramientas:")
send(fd, "haz un largo-trabajo con gordo.txt\r")
check("si la API dice que no cabe, compacta y repite", wait(fd, s, "trabajo terminado", 25) and any("Resumen de la conversaci" in l and '"estrecho"' in l for l in open(log)), s); close(pid, fd)

# Dictado: grabadora, whisper y botón de mentira; todo lo demás, de verdad.
import array, math, wave
bin_ = os.path.join(home, "voz-bin"); os.makedirs(bin_); voice = os.path.join(home, ".pro-agent/voice"); os.makedirs(voice, exist_ok=True)
def program(name, text):
    with open(os.path.join(bin_, name), "w") as f: f.write(text)
    os.chmod(os.path.join(bin_, name), 0o755)
# Va escribiendo a tiempo real: ruido bajo, un segundo de "voz" y ruido bajo otra vez.
program("parecord", "#!" + sys.executable + """ -I
import array, math, os, random, sys, time
out = open(sys.argv[-1], "wb", buffering=0); mode = open(os.environ["HOME"] + "/modo").read(); t = 0
if mode == "roto": sys.exit("Connection refused")
while True:
    loud = mode != "callado" and 0.8 < t < (1.8 if mode == "habla" else 99)
    out.write(array.array("h", [int(math.sin(i * 0.2) * 8000) if loud else random.randint(-30, 30) for i in range(1600)]).tobytes())
    t += 0.1; time.sleep(0.1)
""")
program("whisper-cli", '#!/bin/sh\nprintf "%s\\n" "$@" > "$HOME/whisper.args"; while [ "$1" != -f ]; do shift; done; cp "$2" "$HOME/oido.wav"; cat "$HOME/dicho"\n')
program("paplay", '#!/bin/sh\necho "$1" >> "$HOME/pitidos"\n')
def mode(how, said="\n Arregla la\n función ñ.\n"):
    with open(home + "/modo", "w") as f: f.write(how)
    with open(home + "/dicho", "w") as f: f.write(said)
button_path = home + "/boton"; os.mkfifo(button_path)
voice_conf = home + "/voz.conf"; shutil.copy(conf, voice_conf)
with open(voice_conf, "a") as f: f.write("option voice_button %s\n" % button_path)
venv = {"PATH": bin_ + ":" + os.environ["PATH"]}
gone = lambda: not subprocess.run(["pgrep", "-f", bin_ + "/parecord"], capture_output=True, text=True).stdout
def settle(test, seconds=5):
    end = time.time() + seconds
    while time.time() < end and not test(): time.sleep(0.1)
    return test()
plain_conf = conf; conf = voice_conf; mode("habla")
pid, fd, s = start(env=venv); check("avisa de que el dictado está sin instalar", wait(fd, s, "voz: sin instalar"), s)
send(fd, "/voice\r"); check("/voice dice lo que falta", wait(fd, s, "✗ modelo large-v3-turbo-q5_0") and "✓ grabadora: parecord" in s.text(), s)
send(fd, "\x12"); check("sin instalar, ctrl+r lo explica", wait(fd, s, "para dictar falta algo"), s)
# Compilar, con git y cmake de mentira.
os.rename(bin_ + "/whisper-cli", bin_ + "/luego")
program("git", '#!/bin/sh\ncase "$*" in *clone*) mkdir -p whisper.cpp;; *rev-parse*) echo 96ec4d9823e9d0211944172da35f9f29134af990;; esac\n')
program("cmake", '#!/bin/sh\n[ "$1" = --build ] || exit 0\necho "[  5%] Building C"; echo "[ 45%] Building CXX"; exec sleep 33\n')
send(fd, "/voice install small-q5_1\r")
check("enseña cómo va la compilación", wait(fd, s, "/voice · compilando Whisper") and wait(fd, s, "45%") and "█" in s.text() and "esc cancela" in s.text(), s)
check("y el tiempo que lleva", wait(fd, s, "0:03 · esc cancela"), s)
send(fd, "\x1b"); check("esc la cancela", wait(fd, s, "cancelado") and "compilando" not in s.text(), s)
check("y no deja procesos compilando", settle(lambda: not subprocess.run(["pgrep", "-fx", "sleep 33"], capture_output=True, text=True).stdout))
for f in ["git", "cmake"]: os.remove(bin_ + "/" + f)
os.rename(bin_ + "/luego", bin_ + "/whisper-cli")
program("curl", '#!/bin/sh\nwhile [ "$1" != -o ]; do shift; done; truncate -s 90M "$2"; sleep 2.5; echo falso > "$2"\n')
send(fd, "/voice install small-q5_1\r"); check("enseña cuánto lleva descargado", wait(fd, s, "descargando el modelo (90 de 181 MB)") and "49%" in s.text(), s)
check("no acepta un modelo que no es el esperado", wait(fd, s, "el modelo no se descargó bien") and not [f for f in os.listdir(voice) if f.startswith("ggml")], s)
send(fd, "/voice install otro\r"); check("ni uno desconocido", wait(fd, s, "modelos: large-v3"), s)
os.remove(bin_ + "/curl"); open(voice + "/ggml-large-v3-turbo-q5_0.bin", "w").close()
send(fd, "mira: "); send(fd, "\x12")
check("escucha y lo enseña", wait(fd, s, "♪ escuchando") and "│ ♪ " in s.text(), s)
check("transcribe al callar y lo escribe sin enviarlo", wait(fd, s, "mira: Arregla la función ñ.") and "eco:" not in s.text(), s)
w = wave.open(home + "/oido.wav"); heard = array.array("h", w.readframes(w.getnframes()))
check("whisper recibe un WAV de 16 kHz con la voz", (w.getframerate(), w.getnchannels(), w.getsampwidth()) == (16000, 1, 2) and len(heard) > 16000 and max(heard) > 7900)
args_ = open(home + "/whisper.args").read().split("\n")
check("en español y con el modelo elegido", args_[args_.index("-l") + 1] == "es" and args_[args_.index("-m") + 1].endswith("ggml-large-v3-turbo-q5_0.bin"))
tone = wave.open(voice + "/pitido-inicio.wav"); samples = array.array("h", tone.readframes(tone.getnframes()))
check("pita al empezar y al acabar", len(open(home + "/pitidos").read().split()) == 2 and len(samples) == 1920 and 5000 < max(samples) < 6100 and -6100 < min(samples) < -5000)
check("no queda grabando ni guarda el audio", settle(gone) and not [f for f in os.listdir(voice) if f.startswith("grabando")])
send(fd, "\x15"); mode("sigue")
send(fd, "\x12"); wait(fd, s, "escuchando"); time.sleep(2); send(fd, "\x12")
check("ctrl+r otra vez termina sin esperar al silencio", wait(fd, s, "› Arregla la función ñ."), s)
send(fd, "\x15"); send(fd, "\x12"); wait(fd, s, "escuchando"); time.sleep(0.5); send(fd, "\x1b")
check("esc lo cancela", wait(fd, s, "dictado cancelado") and settle(gone) and "♪" not in s.text(), s)
mode("habla", " [Música]\n"); send(fd, "\x12")
check("no escribe los [ruidos] de whisper", wait(fd, s, "no se ha entendido nada"), s)
mode("roto"); send(fd, "\x12")
check("explica por qué no hay micrófono", wait(fd, s, "no llega audio del micrófono: Connection refused"), s)
mode("callado"); send(fd, "\x12")
check("si no se dice nada, lo deja", wait(fd, s, "no te he oído", 15), s)

# El botón: lo que escribe el núcleo en /dev/input/eventN.
def press(code, value=1):
    for v in ([1, 0] if value else [0]): os.write(button, struct.pack("qqHHi", 0, 0, 1, code, v) + struct.pack("qqHHi", 0, 0, 0, 0, 0))
def plug():
    for _ in range(100):   # sin dejar de leer la pantalla, o el agente se queda parado escribiéndola
        wait(fd, s, "\0", 0.1)
        try: return os.open(button_path, os.O_WRONLY | os.O_NONBLOCK)
        except OSError: pass
    raise SystemExit("nadie lee el botón\n" + s.text())
button = plug()
check("reconoce el botón", "botón de los cascos listo" in s.text(), s)
mode("habla"); press(115); time.sleep(0.5); check("el volumen no es el botón", gone())
press(200); press(201)
check("el botón empieza a escuchar, y play+pausa cuenta una vez", wait(fd, s, "♪ escuchando"), s)
check("lo dictado con el botón se envía", wait(fd, s, "eco: Arregla la función ñ."), s); idle()
mode("sigue"); press(200); wait(fd, s, "escuchando"); time.sleep(1.5); press(201)
check("y el botón también termina", settle(gone, 6) and wait(fd, s, "eco: Arregla"), s); idle()
press(200); wait(fd, s, "escuchando"); send(fd, "/plugin unload voice\r")
# Sin dejar de leer la pantalla: si nadie lee, el agente se para al dibujar.
check("al quitar el plugin, deja de grabar", wait(fd, s, lambda t: gone()), s)
send(fd, "/plugin load " + here + "/build/libvoice.so\r"); wait(fd, s, "voice: cargado")
os.close(button); time.sleep(0.5); button = plug()
press(200); check("y al ponerlo en marcha vuelve el botón", wait(fd, s, "♪ escuchando"), s)
os.kill(pid, signal.SIGKILL); os.waitpid(pid, 0); os.close(fd)
reading = lambda: subprocess.run(["pgrep", "-f", "boton.lock"], capture_output=True, text=True).stdout
check("si matan al agente, nadie sigue grabando ni con el botón", settle(lambda: gone() and not reading()))
os.close(button)
program("evtest", '#!/bin/sh\n[ "$1" = --grab ] || exit 1\necho "  Event type 1 (EV_KEY)"; echo "Event: time 1.5, type 1 (EV_KEY), code 200 (KEY_PLAYCD), value 1"; echo "Event: time 1.6, type 1 (EV_KEY), code 200 (KEY_PLAYCD), value 0"; exec sleep 60\n')
pid, fd, s = start(env=venv); check("con evtest, el botón es solo suyo", wait(fd, s, "♪ escuchando"), s); close(pid, fd); settle(gone)

# Con un servicio en vez de Whisper: la línea «voice» de la configuración.
os.remove(bin_ + "/evtest"); os.remove(home + "/whisper.args"); mode("habla"); model_file = voice + "/ggml-large-v3-turbo-q5_0.bin"
kept = lambda: [f for f in os.listdir(voice) if f.startswith("grabando") and time.time() - os.path.getmtime(voice + "/" + f) < 5]
def using(line, path, key="DEEPSEEK_API_KEY"):
    global conf
    conf = home + "/servicio.conf"; shutil.copy(voice_conf, conf)
    with open(conf, "a") as f: f.write("voice %s   # así\noption voice_%s_url http://127.0.0.1:%s%s\noption voice_%s_key_env %s\n" % (line, line.split()[0], open(server_port).read(), path, line.split()[0], key))
using("deepseek", "/v1/tools/asr"); os.remove(model_file)
pid, fd, s = start(env=venv); check("con un servicio no hace falta Whisper", wait(fd, s, "voz: ctrl+r"), s); button = plug()
send(fd, "/voice\r"); check("/voice dice quién transcribe y que falta la reserva", wait(fd, s, "✓ transcribe DeepSeek") and "✗ modelo large" in s.text(), s)
send(fd, "\x12"); check("DeepSeek transcribe lo dictado, sin Whisper", wait(fd, s, "› Desde la «nube».") and not os.path.exists(home + "/whisper.args") and "♪" not in s.text(), s)
kind, sent = open(log + ".voz", "rb").read().split(b"\n", 1); at = sent.index(b"RIFF"); size = struct.unpack("<I", sent[at + 4:at + 8])[0] + 8
check("recibe el WAV entero en el campo file", kind.startswith(b"multipart/form-data") and b'name="file"; filename="dictado.wav"' in sent[:at] and size > 32000 and sent[at + size:].startswith(b"\r\n--"))
check("y el audio se borra", settle(lambda: not kept()))
send(fd, "\x15"); press(200); check("con el botón también se envía", wait(fd, s, "eco: Desde la «nube»."), s); idle()
open(log + ".saturado", "w").close(); send(fd, "\x12"); check("si falla y no hay Whisper, dice las dos cosas", wait(fd, s, "DeepSeek: está saturado. Whisper lo haría"), s)
open(model_file, "w").close(); send(fd, "\x12")
check("si falla, Whisper transcribe la misma grabación", wait(fd, s, "› Arregla la función ñ.") and "está saturado. Lo transcribe Whisper" in s.text(), s); os.remove(log + ".saturado")
send(fd, "\x15"); before = open(conf).read(); send(fd, "/voice u"); check("detrás de /voice se ofrece use", wait(fd, s, "quién transcribe: whisper"), s)
send(fd, "se "); check("y detrás, los servicios: cuál está en uso y qué clave falta", wait(fd, s, "falta GEMINI_API_KEY") and "le envía el audio · en uso" in s.text(), s)
send(fd, "whi\r"); check("/voice use lo cambia en marcha", wait(fd, s, "✓ transcribe Whisper, en tu equipo"), s); os.remove(home + "/whisper.args")
check("y en la configuración, sin tocar lo demás", open(conf).read() == before.replace("voice deepseek   # así", "voice whisper   # así"))
send(fd, "\x12"); check("y también lo usa el proceso que graba", wait(fd, s, "› Arregla la función ñ.") and os.path.exists(home + "/whisper.args"), s)
send(fd, "\x15"); send(fd, "/voice use claude\r"); check("uno que no transcribe se rechaza", wait(fd, s, "no sé transcribir con «claude»"), s)
send(fd, "/plugin reload voice\r"); wait(fd, s, "voice: recargado"); send(fd, "/clear\r"); send(fd, "/voice\r"); check("al recargar el plugin se mantiene lo elegido", wait(fd, s, "✓ transcribe Whisper, en tu equipo"), s)
check("y no se guarda", "voice whisper " in open(conf).read())
close(pid, fd); settle(gone); os.close(button)
using("deepseek", "/v1/tools/asr")
pid, fd, s = start(key="mala", env=venv); wait(fd, s, "voz: ctrl+r"); send(fd, "\x12")
check("con una clave que no vale, lo dice y sigue Whisper", wait(fd, s, "› Arregla la función ñ.") and "DeepSeek: la clave no vale" in s.text(), s); close(pid, fd)
using("deepseek", "/v1/tools/asr", "NO_ESTA"); pid, fd, s = start(env=venv); wait(fd, s, "voz: ctrl+r"); send(fd, "\x12")
check("sin la clave, también", wait(fd, s, "› Arregla la función ñ.") and "falta la clave NO_ESTA" in s.text(), s); close(pid, fd)
using("groq otro-modelo", "/v1/audio/transcriptions"); pid, fd, s = start(env=venv); wait(fd, s, "voz: ctrl+r"); send(fd, "\x12")
check("un servicio como el de OpenAI", wait(fd, s, "› Por el fichero."), s); sent = open(log + ".voz", "rb").read()
check("con el modelo y el idioma elegidos", b'name="model"\r\n\r\notro-modelo\r\n' in sent and b'name="language"\r\n\r\nes\r\n' in sent and b"RIFF" in sent); close(pid, fd)
using("gemini", "/voz/chat/completions"); pid, fd, s = start(env=venv); wait(fd, s, "voz: ctrl+r"); send(fd, "\x12")
check("y uno como el de Gemini", wait(fd, s, "› Por el mensaje."), s)
sent = json.load(open(log + ".voz")); audio = sent["messages"][0]["content"][1]["input_audio"]
check("con el audio en el mensaje", sent["model"] == "gemini-flash-latest" and audio["format"] == "wav" and base64.b64decode(audio["data"])[:4] == b"RIFF")
send(fd, "\x15"); send(fd, "/voice use gemini sordo\r"); wait(fd, s, "(sordo)"); send(fd, "\x12")
check("si el modelo no admite audio, Whisper", wait(fd, s, "› Arregla la función ñ.") and "Gemini: error 400: no admite audio" in s.text(), s); close(pid, fd)
using("claude", "/x"); wrong = subprocess.run([here + "/build/pro-agent", "--config", conf, "-p", "hola"], capture_output=True, text=True, env={**os.environ, "HOME": home, "DEEPSEEK_API_KEY": "x"})
check("en la configuración, lo explica", wrong.returncode != 0 and "Vale: whisper, deepseek, gemini" in wrong.stdout + wrong.stderr)
conf = voice_conf; prepare = subprocess.run([here + "/build/pro-agent", "--config", conf, "--worker", here + "/build/libvoice.so", "worker:voice-install", ""], capture_output=True, text=True, env={**os.environ, **venv, "HOME": home}).stdout
check("install.sh recibe la orden que prepara Whisper", "ggml-large-v3-turbo-q5_0.bin" in prepare and subprocess.run(["sh", "-c", prepare + "\n"], pass_fds=(), env={**os.environ, **venv, "HOME": home}).returncode == 0)
conf = plain_conf

# Modo -p.
def run(*args, stdin="", env=None, where=None):
    e = {k: v for k, v in os.environ.items() if not k.startswith("OPENAI_")}; e.update({"HOME": home, "DEEPSEEK_API_KEY": "test-key", **(env or {})})
    return subprocess.run([here + "/build/pro-agent", "--config", where or conf, *args], input=stdin, capture_output=True, text=True, cwd=work, env=e, timeout=40)
r = run("-p", "hola -p")
check("-p responde por la salida y sale", r.returncode == 0 and r.stdout == "eco: hola -p\n" and r.stderr == "", None)
r = run("--json", "-p", "-", stdin="por la entrada\n"); data = json.loads(r.stdout)
check("-p - lee la entrada y --json da el resultado", data["result"] == "eco: por la entrada" and data["error"] == "" and data["input_tokens"] == 11 and os.path.exists(data["session"]))
r = run("-p", script(["bash", {"command": "touch sin-permiso.txt"}], ["glob", {"pattern": "notas.md"}]), "--no-session")
check("-p no hace lo que necesita permiso", r.returncode == 0 and not os.path.exists(work + "/sin-permiso.txt") and "nadie puede autorizarlo" in results(script(["bash", {"command": "touch sin-permiso.txt"}], ["glob", {"pattern": "notas.md"}]))[-2])
run("--allow", "bash(touch:*)", "-p", script(["bash", {"command": "touch con-permiso.txt"}])); check("salvo con --allow", os.path.exists(work + "/con-permiso.txt"))
run("--yes", "-p", script(["write", {"path": "con-yes.txt", "content": "x"}], ["bash", {"command": "rm -rf ."}])); check("o con --yes, que no llega a borrar el proyecto", os.path.exists(work + "/con-yes.txt"))
r = run("-p", "caida"); check("-p avisa del error y sale con 1", r.returncode == 1 and "servidor saturado" in r.stderr and r.stdout == "")
r = run("-p", "qué dice @notas.md"); check("-p admite @ruta", "contenido de las notas" in content("")[0])
r = run("--opcion-rara"); check("explica cómo se usa", r.returncode == 2 and "--allow regla" in r.stdout)
busy = subprocess.Popen([here + "/build/pro-agent", "--config", conf, "--allow", "bash", "-p", script(["bash", {"command": "sleep 33"}])], cwd=work, env={**os.environ, "HOME": home, "DEEPSEEK_API_KEY": "test-key"}, stdout=subprocess.DEVNULL, start_new_session=True)
alive = lambda: subprocess.run(["pgrep", "-fx", "sleep 33"], capture_output=True, text=True).stdout.split()
for _ in range(60):
    if alive(): break
    time.sleep(0.1)
running = alive(); os.killpg(busy.pid, signal.SIGINT); busy.wait(); time.sleep(0.3)
check("ctrl+c para también lo que estaba ejecutando", running and not alive())
r = run("--json", "-p", script(["agent", {"prompt": "investiga esto"}])); data = json.loads(r.stdout)
nested = [json.loads(l) for l in open(log) if json.loads(l)["messages"][-1]["content"] == "investiga esto"]
check("el agente encargado responde con su conclusión", results(script(["agent", {"prompt": "investiga esto"}]))[-1] == "eco: investiga esto" and data["result"] == "guion acabado")
check("no puede encargar a otro ni ve esta conversación", nested and "agent" not in [t["function"]["name"] for t in nested[0]["tools"]] and len(nested[0]["messages"]) == 2)
check("y lo que gasta se suma", data["input_tokens"] == 33)

# --progress: lo que va haciendo, según ocurre.
def steps(out): return [json.loads(l) for l in out.splitlines()]
def joined(events, kind): return "".join(e["text"] for e in events if e["type"] == kind)
put(work + "/pista.txt", "una pista\n")
look = script(["read", {"path": "pista.txt"}])
r = run("--progress", "--json", "-p", look); ev = steps(r.stdout)
check("--progress --json cuenta cada paso", [e["type"] for e in ev if e["type"] in ("tool", "tool_result", "result")] == ["tool", "tool_result", "result"] and ev[-1]["type"] == "result")
check("con el razonamiento y el texto a trozos", joined(ev, "reasoning") == "pienso un rato" * 2 and joined(ev, "text") == ev[-1]["result"] == "guion acabado")
check("y las herramientas con sus argumentos", [(e["tool"], json.loads(e["args"])) for e in ev if e["type"] == "tool"] == [("read", {"path": "pista.txt"})] and "una pista" in joined(ev, "tool_result"))
r = run("--progress", "-p", look)
check("--progress sin --json se puede leer", r.returncode == 0 and r.stderr == "" and r.stdout.startswith("~ pienso un rato\n● ") and "  │ una pista" in r.stdout and r.stdout.endswith("\nguion acabado\n"))
r = run("-p", look); check("sin --progress solo sale la respuesta", r.stdout == "guion acabado\n")
r = run("--progress", "--json", "-p", script(["agent", {"prompt": look}])); ev = steps(r.stdout); inner = [e["event"] for e in ev if e["type"] == "agent"]
check("y enseña lo que hace un agente encargado", [e["tool"] for e in inner if e["type"] == "tool"] == ["read"] and joined(inner, "text") == "guion acabado" and all(e["type"] != "result" for e in inner))
check("sin meterlo en la conversación", results(script(["agent", {"prompt": look}]))[-1] == "guion acabado" and joined(ev, "tool_result") == "guion acabado")
r = run("--progress", "-p", script(["agent", {"prompt": look}])); check("con margen en el texto", "\n    ~ pienso un rato\n" in r.stdout and "\n      │ una pista" in r.stdout)
r = run("--progress", "--json", "-p", "caida"); ev = steps(r.stdout)
check("avisa de los reintentos y del error", r.returncode == 1 and any(e["type"] == "retry" for e in ev) and any(e["type"] == "error" for e in ev) and "servidor saturado" in ev[-1]["error"])
r = run("--progress", "--json", "-p", "corte-p"); ev = steps(r.stdout); cut = [e["type"] for e in ev].index("retry")
check("tras un corte, lo repetido llega después de retry", joined(ev[cut:], "text") == ev[-1]["result"] == "eco: corte-p")
argv = [here + "/build/pro-agent", "--config", conf, "--allow", "bash", "--progress", "--json", "-p"]
environ = {**os.environ, "HOME": home, "DEEPSEEK_API_KEY": "test-key"}
live = subprocess.Popen([*argv, script(["bash", {"command": "sleep 34"}])], cwd=work, env=environ, stdout=subprocess.PIPE, text=True)
for l in live.stdout:
    if json.loads(l)["type"] == "tool": break
check("el progreso llega mientras trabaja", live.poll() is None)
live.kill(); live.wait(); live.stdout.close(); subprocess.run(["pkill", "-fx", "sleep 34"])
gone_reader = subprocess.Popen([*argv, script(["bash", {"command": "sleep 1"}], ["bash", {"command": "touch nadie-mira.txt; sleep 1"}], ["bash", {"command": "touch nadie-mira-2.txt"}])], cwd=work, env=environ, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
gone_reader.stdout.readline(); gone_reader.stdout.close()
try: code = gone_reader.wait(15)
except subprocess.TimeoutExpired: code = 0; gone_reader.kill()
check("si nadie lee, se para", code != 0 and not os.path.exists(work + "/nadie-mira.txt"))

# La barra de agentes.
side = lambda: [row[60:] for row in s.text().split("\n")]
def panel(title): return next((i for i, row in enumerate(side()) if row.startswith("╭") and title in row), -1)
pid, fd, s = start(); wait(fd, s, "herramientas:")
check("sin agentes no hay barra", "╭" not in "".join(side()[:20]), s)
send(fd, script(["agent", {"prompt": "busca la primera"}], ["agent", {"prompt": look}]) + "\r")
check("los agentes salen a la derecha, uno debajo de otro", wait(fd, s, "guion acabado") and settle(lambda: wait(fd, s, "✓ terminado · 1", 1)) and 0 == panel("busca la") < panel("guion [["), s)
check("cada uno con lo suyo", "eco: busca la primera" in "".join(side()[:panel("guion [[")]).replace(" │", "") and any("una pista" in row for row in side()[panel("guion [["):]), s)
check("y la conversación, a la izquierda", any("│ guion acabado" in row[:59] for row in s.text().split("\n")), s)
send(fd, "\x02"); check("ctrl+b la oculta", settle(lambda: not wait(fd, s, "terminado", 0.2)), s)
send(fd, "\x02"); check("y la vuelve a enseñar", wait(fd, s, "✓ terminado"), s)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", H, 70, 0, 0)); check("en una terminal estrecha no hay barra", settle(lambda: not wait(fd, s, "terminado", 0.2)), s)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", H, W, 0, 0)); wait(fd, s, "✓ terminado")
send(fd, script(*[["agent", {"prompt": "busca %d" % n}] for n in range(5)]) + "\r")
check("si no caben, quita los más antiguos", wait(fd, s, "3 agentes antes") and wait(fd, s, "busca 4") and settle(lambda: not wait(fd, s, "trabajando", 0.2)) and panel("busca 0") < 0 < panel("busca 4"), s)
send(fd, "/clear\r"); check("/clear la vacía", settle(lambda: not wait(fd, s, "terminado", 0.2)), s)
send(fd, script(["agent", {"prompt": "caida"}]) + "\r")
check("se ve trabajando y sus reintentos", wait(fd, s, "trabajando") and wait(fd, s, "- el modelo no"), s)
send(fd, "\x1b"); check("esc lo cancela", wait(fd, s, "✗ cancelado"), s)
close(pid, fd)

# Modelos guardados.
url = "http://127.0.0.1:" + open(server_port).read()
other = {"OTRA_CLAVE": "test-key", "DEEPSEEK_API_KEY": "clave-de-deepseek"}
def asked(): return last_request()["model"]
pid, fd, s = start(env=other); wait(fd, s, "herramientas:")
send(fd, "/models\r"); check("sin modelos guardados, está el de la configuración y dónde buscar más", wait(fd, s, "› base") and "más…" in s.text() and "lista de un proveedor" in s.text(), s); send(fd, "\x1b"); time.sleep(0.3)
send(fd, "/models add otro model=fake-2 url=%s key=OTRA_CLAVE context=5000\r" % url); check("guarda uno", wait(fd, s, "Guardado otro"), s)
send(fd, "/models add sinclave model=fake-3 url=%s key=NO_ESTA\r" % url); check("avisa si falta la variable", wait(fd, s, "Ojo: falta la variable"), s)
send(fd, "/models add malo model=x url=%s key=sk-1234\r" % url); check("no admite una clave en vez de su variable", wait(fd, s, "no la clave") and "sk-1234" not in open(home + "/.pro-agent/models").read(), s)
send(fd, "/models add base model=x\r"); check("ni pisar el de la configuración", wait(fd, s, "elige otro nombre"), s)
# «enter elige» sale también en la lista de órdenes que se ofrece al teclear: se espera el título.
send(fd, "/model\r"); check("/model enseña los que hay y empieza en el que se usa", wait(fd, s, "─ Modelo ─") and "› base" in s.text() and "falta NO_ESTA" in s.text(), s)
send(fd, "\x1b"); check("esc cierra la lista", settle(lambda: not wait(fd, s, "─ Modelo ─", 0.2)), s)
send(fd, "/model\r"); wait(fd, s, "─ Modelo ─"); send(fd, "\x1b[B"); check("las flechas mueven", wait(fd, s, "› otro"), s)
send(fd, "\r"); check("enter lo elige y se ve en el borde", wait(fd, s, "modelo: otro (fake-2)") and wait(fd, s, "─ otro (fake-2) ─"), s)
send(fd, "con el otro\r"); check("y se usa, con su clave", wait(fd, s, "eco: con el otro") and asked() == "fake-2", s)
send(fd, "/model sinclave\r"); check("a uno sin clave no cambia: la pide", wait(fd, s, "Pega la clave de") and "(NO_ESTA)" in s.text(), s); send(fd, "\x1b"); check("y si no se da, sigue el de antes", settle(lambda: not wait(fd, s, "Pega la clave", 0.2)) and "─ otro (fake-2) ─" in s.text(), s)
send(fd, script(["agent", {"prompt": "quién eres"}]) + "\r"); wait(fd, s, "guion acabado")
check("un agente encargado usa el mismo modelo", [q["model"] for q in map(json.loads, open(log)) if q["messages"][-1]["content"] == "quién eres"] == ["fake-2"], s)
send(fd, "/plugin reload llm-openai\r"); wait(fd, s, "recargado"); send(fd, "tras recargar\r")
check("al recargar el plugin sigue el mismo", wait(fd, s, "eco: tras recargar") and asked() == "fake-2", s)
shutil.copy(here + "/build/libllm_openai.so", home + "/otro_llm.so"); send(fd, "/plugin load %s/otro_llm.so --replace\r" % home); wait(fd, s, "otro_llm.so» a tui"); send(fd, "tras cambiarlo\r")
check("y al cambiarlo por otro, también", wait(fd, s, "eco: tras cambiarlo") and asked() == "fake-2" and "─ otro (fake-2) ─" in s.text(), s)
send(fd, "/model base\r"); wait(fd, s, "modelo: fake\n"); send(fd, "con el primero\r"); check("base vuelve al de la configuración, con su clave", wait(fd, s, "bad key"), s)
send(fd, "/models default otro\r"); check("se puede elegir con cuál empezar", wait(fd, s, "se empieza con otro"), s)
close(pid, fd)
r = run("-p", "por defecto", env=other); check("-p empieza con el de por defecto", r.stdout == "eco: por defecto\n" and asked() == "fake-2")
r = run("-p", "uno", "--model", "base"); check("--model elige uno guardado", r.returncode == 0 and asked() == "fake")
r = run("-p", "dos", "--model", "fake-9"); check("o el nombre que sea, con el mismo proveedor", r.returncode == 0 and asked() == "fake-9")
r = run("-p", "tres", "--model", "sinclave"); check("y si falta la clave lo dice y no sigue", r.returncode == 1 and "NO_ESTA" in r.stderr)
r = run("-p", "cuatro", env={"OPENAI_BASE_URL": url, "OPENAI_API_KEY": "test-key", "OPENAI_MODEL": "de-env"}); check("las variables OPENAI_* mandan sobre el de por defecto", asked() == "de-env")
r = run("--models", env=other); check("--models los enseña", r.returncode == 0 and "otro  fake-2 · 127.0.0.1" in r.stdout and "por defecto" in r.stdout)
see = script(["bash", {"command": "echo \"[$OTRA_CLAVE]\""}])
run("--allow", "bash", "-p", see, env=other); check("bash no ve las claves de los guardados", results(see)[-1].strip() == "[]")
pid, fd, s = start(); check("si al de por defecto le falta la clave, avisa y sigue con el de la configuración", wait(fd, s, "falta la variable de entorno OTRA_CLAVE") and "─ fake ─" in s.text(), s)
send(fd, "/models remove otro\r"); check("se quita", wait(fd, s, "Quitado otro") and "otro" not in open(home + "/.pro-agent/models").read(), s)
close(pid, fd); os.remove(home + "/.pro-agent/models")

# Elegir de la lista que da el proveedor.
host = url[7:]; stored_models = lambda: open(home + "/.pro-agent/models").read() if os.path.exists(home + "/.pro-agent/models") else ""
asked_lists = lambda: [json.loads(l) for l in open(log + ".lista")] if os.path.exists(log + ".lista") else []
pid, fd, s = start(env={"GROQ_API_KEY": "", "OTRA_CLAVE": "test-key"}); wait(fd, s, "herramientas:")
send(fd, "/model\r"); wait(fd, s, "más…"); send(fd, "\x1b[A"); wait(fd, s, "› más…"); send(fd, "\r")
check("más… enseña los proveedores, primero el que se usa", wait(fd, s, "› " + host) and "deepseek" in s.text() and "ollama" in s.text(), s)
check("y qué clave le falta a cada uno", "falta GROQ_API_KEY" in s.text(), s)
send(fd, "\r"); check("enseña los modelos del proveedor, los nuevos primero", wait(fd, s, "› fake-nuevo") and "200k tokens" in s.text() and "fake-viejo" in s.text(), s)
check("solo los que son para conversar, y sin nombres raros", "embedding" not in s.text() and "malo" not in s.text(), s)
send(fd, "\r"); check("elegir uno lo guarda y lo usa", wait(fd, s, "modelo: fake-nuevo") and stored_models() == "fake-nuevo model=fake-nuevo url=%s key=DEEPSEEK_API_KEY context=200000\n" % url, s)
send(fd, "de la lista\r"); check("con su clave", wait(fd, s, "eco: de la lista") and asked() == "fake-nuevo", s); time.sleep(1.0)
send(fd, "/models from %s\r" % host); check("la próxima vez sale como guardado", wait(fd, s, "200k tokens · guardado"), s); send(fd, "\r"); time.sleep(0.5); check("y no se guarda dos veces", stored_models().count("\n") == 1, s)
send(fd, "/models from groq\r"); check("sin clave no pregunta al proveedor: la pide", wait(fd, s, "Pega la clave de api.groq.com") and "(GROQ_API_KEY)" in s.text(), s); send(fd, "\x1b"); check("y esc lo deja", settle(lambda: not wait(fd, s, "Pega la clave", 0.2)) and not os.path.exists(home + "/.pro-agent/keys"), s)
send(fd, "/models from nadie\r"); check("un proveedor que no existe", wait(fd, s, "no se conoce el proveedor nadie"), s)
send(fd, "/models from %s/nada\r" % url); check("uno que no da la lista", wait(fd, s, "responde 404"), s)
send(fd, "/models from http://127.0.0.1:1/v1\r"); check("uno que no contesta", wait(fd, s, "no se ha podido preguntar"), s)
before = len(asked_lists()); send(fd, "/models from %s key=sk-1234\r" % url); check("ni aquí se admite una clave escrita", wait(fd, s, "no la clave") and len(asked_lists()) == before, s)
send(fd, "/models from %s\r" % url); check("si pide clave, dice cómo ponerla", wait(fd, s, "pide una clave"), s)
send(fd, "/models from %s key=OTRA_CLAVE\r" % url); check("y con su variable, la da", wait(fd, s, "› fake-nuevo"), s); send(fd, "\x1b"); time.sleep(0.3)
send(fd, "/models from %s/muchos\r" % url); check("si son muchos, se busca escribiendo", wait(fd, s, "tiene 60 modelos") and wait(fd, s, "› casa0/modelo-0") and "60 en total" in s.text(), s)
check("los nombres largos se leen enteros", "casa1/modelo-1-con-nombre-largo" in s.text(), s)
send(fd, "casa2 -59"); check("con trozos del nombre", wait(fd, s, "› casa2/modelo-59-con-nombre-largo") and "casa0" not in s.text().split("╭")[-2][-300:], s)
send(fd, "\r"); check("y enter lo elige", wait(fd, s, "modelo: casa2/modelo-59-con-nombre-largo") and "url=%s/muchos\n" % url in stored_models(), s)
check("sin clave si no se dice ninguna", asked_lists()[-1] == {"path": "/muchos/models", "key": None}, s)
send(fd, "/models from o"); check("/models from ofrece los proveedores", wait(fd, s, "› ollama") and "openrouter" in s.text(), s); send(fd, "\x7f" * 14); wait(fd, s, "escribe una petición")
check("no deja ficheros con la clave", not [f for f in os.listdir(home + "/.pro-agent/tmp") if f.startswith("models-")] if os.path.exists(home + "/.pro-agent/tmp") else True)
close(pid, fd); os.remove(home + "/.pro-agent/models")

# Poner la clave que falta.
keys_file = home + "/.pro-agent/keys"
pid, fd, s = start(key=""); wait(fd, s, "herramientas:")
send(fd, "/model\r"); check("dice que falta la del que se usa", wait(fd, s, "falta DEEPSEEK_API_KEY"), s); send(fd, "\r")
check("al elegirlo la pide en una ventana", wait(fd, s, "clave de base") and "Pega la clave de " + host in s.text(), s)
send(fd, "\r"); check("vacía no vale", wait(fd, s, "falta la clave") and not os.path.exists(keys_file), s)
send(fd, "con espacios\r"); check("ni con espacios", wait(fd, s, "no lleva espacios"), s); send(fd, "\x15")
send(fd, "\x1b[200~test-key\n\x1b[201~"); check("pegada, no se ve", wait(fd, s, "•" * 8) and "test-key" not in s.text(), s)
send(fd, "\r"); check("se guarda y sigue con el modelo", wait(fd, s, "clave de base guardada") and wait(fd, s, "modelo: fake") and "Pega la clave" not in s.text(), s)
check("en un fichero que solo lee la persona", open(keys_file).read() == "DEEPSEEK_API_KEY=test-key\n" and os.stat(keys_file).st_mode & 0o777 == 0o600 and not os.path.exists(keys_file + ".new"))
send(fd, "ya va\r"); check("y vale al momento", wait(fd, s, "eco: ya va"), s); time.sleep(1.0)
send(fd, script(["agent", {"prompt": "hijo"}]) + "\r"); check("también para los agentes encargados", wait(fd, s, "guion acabado") and any(json.loads(l)["messages"][-1]["content"] == "hijo" for l in open(log)), s); time.sleep(1.0)
send(fd, "/models key %s\r" % host); wait(fd, s, "Pega la clave"); send(fd, "mala\r"); check("se puede cambiar, y se dice si no vale", wait(fd, s, lambda t: "no acepta la clave de" in t and "para cambiarla: /models key" in t), s)
send(fd, "/models key %s\r" % host); wait(fd, s, "Pega la clave"); send(fd, "test-key\r"); check("al ponerla bien sigue con la lista", wait(fd, s, "› fake-nuevo"), s); send(fd, "\x1b"); time.sleep(0.3)
send(fd, "/models key sk-secreta\r"); check("escrita en la orden no se guarda ni se repite", wait(fd, s, "se escribe en la ventana") and "secreta" not in open(keys_file).read(), s)
close(pid, fd)
r = run("-p", "guardada", env={"DEEPSEEK_API_KEY": ""}); check("-p también la usa", r.stdout == "eco: guardada\n")
r = run("--allow", "bash", "-p", see.replace("OTRA_CLAVE", "DEEPSEEK_API_KEY"), env={"DEEPSEEK_API_KEY": ""}); check("bash no la ve en su entorno", results(see.replace("OTRA_CLAVE", "DEEPSEEK_API_KEY"))[-1].strip() == "[]")
r = run("-p", "exportada", env={"DEEPSEEK_API_KEY": "otra"}); check("la exportada manda", "bad key" in r.stdout + r.stderr)
pid, fd, s = start(key=""); wait(fd, s, "herramientas:"); send(fd, "/models key base remove\r"); check("se quita", wait(fd, s, "Quitada la clave de base") and open(keys_file).read() == "", s); close(pid, fd); os.remove(keys_file)

# --- La lista de órdenes ---
pid, fd, s = start(); wait(fd, s, "herramientas:")
send(fd, "/"); check("al poner / salen las órdenes, con lo que hacen", wait(fd, s, "tab completa") and "› /help" in s.text() and "empieza otra conversación" in s.text(), s)
send(fd, "mod"); check("se queda con las que encajan", wait(fd, s, "› /model ") and "/models" in s.text() and "modelos guardados" in s.text() and "empieza otra" not in s.text(), s)
send(fd, "\x1b[B"); check("las flechas mueven la marca", wait(fd, s, "› /models"), s)
send(fd, "\t"); check("tab la completa, y salen sus opciones", wait(fd, s, lambda t: "tab completa · enter elige" in t and "add " in t and "default " in t), s)
send(fd, "x"); check("y se sigue escribiendo detrás", wait(fd, s, "/models x"), s)
send(fd, "\x7f" * 9); wait(fd, s, "escribe una petición"); send(fd, "/too\r"); check("enter ejecuta la marcada", wait(fd, s, "herramientas: read") and "orden desconocida" not in s.text(), s)
send(fd, "/"); wait(fd, s, "tab completa"); send(fd, "\x1b"); check("esc la cierra sin borrar lo escrito", wait(fd, s, lambda t: "tab completa" not in t and "/ " in t.split("╭")[-1] and "escribe" not in t.split("╭")[-1]), s)
send(fd, "n"); check("y al seguir vuelve", wait(fd, s, "› /new"), s)
send(fd, "\x7f\x7f"); wait(fd, s, "escribe una petición"); send(fd, "hola\r"); wait(fd, s, "eco: hola"); time.sleep(1.0); send(fd, "/tools\r"); time.sleep(0.3)
send(fd, "\x1b[A"); send(fd, "\x1b[A"); check("en el historial las flechas siguen siendo del historial", wait(fd, s, lambda t: "tab completa" not in t and "hola" in t.split("╭")[-1]), s)
send(fd, "\x7f" * 4 + "/nada"); check("sin ninguna que encaje no hay lista", wait(fd, s, lambda t: "/nada" in t.split("╭")[-1] and "tab completa" not in t), s)
send(fd, "\r"); check("y se dice", wait(fd, s, "orden desconocida: /nada"), s)
close(pid, fd)
put(work + "/docs/guia.md", "GUIA"); put(work + "/docs/un sitio/nota.txt", "NOTA"); put(work + "/.oculto", "x")
os.makedirs(home + "/.pro-agent", exist_ok=True)
with open(home + "/.pro-agent/models", "w") as f: f.write("rapido model=fake-2\nraro model=fake-3\n")
os.makedirs(home + "/.pro-agent/skills/repasar"); open(home + "/.pro-agent/skills/repasar/SKILL.md", "w").write("---\nname: repasar\ndescription: Repasa los cambios\n---\nMira el diff.\n")
pid, fd, s = start(); wait(fd, s, "herramientas:")
last = lambda t: t.split("╭")[-1]
send(fd, "/model "); check("/model ofrece los modelos, primero el que está en uso", wait(fd, s, "› base") and "en uso" in s.text() and "rapido" in s.text() and "fake-3" in s.text(), s)
send(fd, "rap\r"); check("y enter lo elige", wait(fd, s, "modelo: rapido"), s)
send(fd, "/models remove ra"); wait(fd, s, "› rapido"); send(fd, "\x1b[B\r"); check("/models remove ofrece los guardados", wait(fd, s, "Quitado raro"), s)
send(fd, "/skill rep"); check("/skill ofrece las skills", wait(fd, s, "› repasar") and "Repasa los cambios" in s.text(), s)
send(fd, "\t"); check("tab la deja lista para la petición", wait(fd, s, lambda t: "/skill repasar" in last(t) and "enter elige" not in t), s); send(fd, "\x7f" * 20)
send(fd, "mira @doc"); check("@ ofrece los ficheros", wait(fd, s, "› docs/") and "carpeta" in s.text(), s)
send(fd, "\t"); check("tab entra en la carpeta y la lista sigue", wait(fd, s, lambda t: "mira @docs/" in last(t) and "guia.md" in t.split("╭")[-2]), s)
send(fd, "\x1b[B\t"); check("otra vez tab, con comillas si hay espacios", wait(fd, s, lambda t: 'mira @"docs/un sitio/' in last(t) and "nota.txt" in t), s)
send(fd, "\r"); check("enter escribe el fichero sin enviar", wait(fd, s, lambda t: 'mira @"docs/un sitio/nota.txt"' in last(t) and "eco:" not in t), s)
send(fd, "y @docs/guia.md\r"); check("y con la ruta entera, enter envía", wait(fd, s, "eco:") and "▣ docs/un sitio/nota.txt" in s.text() and "▣ docs/guia.md" in s.text(), s); time.sleep(1.0)
send(fd, "@"); wait(fd, s, "enter elige"); check("los ocultos no salen", ".oculto" not in s.text()); send(fd, ".oc"); check("salvo que se pidan", wait(fd, s, "› .oculto"), s); send(fd, "\x7f" * 4)
send(fd, "escribe a ana@do"); check("un correo no es una ruta", wait(fd, s, lambda t: "ana@do" in last(t) and "enter elige" not in t), s); send(fd, "\x7f" * 20)
if os.environ.get("HOLA"):
    send(fd, "/plugin load %s/completa.so\r" % os.environ["HOLA"]); check("otro plugin puede ocupar su sitio", wait(fd, s, "otra-lista: cargado"), s)
    send(fd, "/"); check("y manda el suyo", wait(fd, s, "› la mía") and "empieza otra" not in s.text(), s); send(fd, "\x7f")
    send(fd, "/plugin unload otra-lista\r"); wait(fd, s, "otra-lista: descargado"); send(fd, "/"); check("al quitarlo vuelve el de antes", wait(fd, s, "empieza otra conversación"), s); send(fd, "\x7f")
if os.environ.get("HOLA"):
    send(fd, "/plugin load %s/vista.so\r" % os.environ["HOLA"]); wait(fd, s, "otra-vista: cargado"); send(fd, "/mod")
    check("la vista se cambia aparte", wait(fd, s, "=> /model") and "-- /models" in s.text() and "fin de la lista" in s.text() and "tab completa" not in s.text(), s)
    send(fd, "\x1b[B"); check("y las teclas siguen", wait(fd, s, "=> /models"), s); send(fd, "\x7f" * 4)
    send(fd, "@doc"); check("también para lo de los demás plugins", wait(fd, s, "=> docs/"), s); send(fd, "\x7f" * 4)
    send(fd, "/plugin unload otra-vista\r"); wait(fd, s, "otra-vista: descargado"); send(fd, "/mod"); check("al quitarla vuelve la de antes", wait(fd, s, "› /model ") and "tab completa" in s.text(), s); send(fd, "\x7f" * 4)
send(fd, "/plugin unload complete\r"); wait(fd, s, "complete: descargado"); send(fd, "/too"); check("sin plugin no hay lista", wait(fd, s, lambda t: "/too" in last(t) and "las herramientas que" not in t), s)
send(fd, "ls\r"); check("y las órdenes siguen", wait(fd, s, "herramientas: read"), s)
send(fd, "mira @doc"); check("tampoco para lo de los demás plugins", wait(fd, s, lambda t: "mira @doc" in last(t) and "› docs/" not in t and "carpeta" not in t.split("╭")[-2][-200:]), s)
close(pid, fd); os.remove(home + "/.pro-agent/models"); shutil.rmtree(home + "/.pro-agent/skills"); shutil.rmtree(work + "/docs"); os.remove(work + "/.oculto")

# --- El gestor de plugins ---
gestor = os.path.join(home, "gestor.conf")
with open(gestor, "w") as f: f.write(open(conf).read() + "plugin %s/build/libmanager.so\n" % here)
def start_with(path):
    global conf
    old, conf = conf, path
    try: return start()
    finally: conf = old
def cli(*args): return subprocess.run([here + "/build/pro-agent", "--config", os.path.join(home, "gestor.conf"), *args], cwd=work, env=dict(os.environ, HOME=home, DEEPSEEK_API_KEY="x"), capture_output=True, text=True, stdin=subprocess.DEVNULL, timeout=30)
off = home + "/.pro-agent/plugins.off"
pid, fd, s = start_with(gestor); wait(fd, s, "herramientas:")
foot = lambda t: t.split("╰")[-1]
check("el gestor no está a la vista", wait(fd, s, "↑0 ↓0") and "plugins" not in foot(s.text()), s)
send(fd, "\x10"); check("ctrl+p abre la ventana con los plugins", wait(fd, s, "puestos ·") and "[✓] complete" in s.text() and "esc cierra" in s.text(), s)
send(fd, "\x1b[B" * 5); wait(fd, s, "› [✓] complete"); send(fd, " "); check("espacio quita el marcado", wait(fd, s, "[ ] complete"), s)
send(fd, "\x1b"); check("esc la cierra", wait(fd, s, lambda t: "puestos ·" not in t and "complete: quitado" in t), s)
send(fd, "/mod"); check("y al escribir ya no sale nada", wait(fd, s, lambda t: "/mod" in t.split("╭")[-1] and "modelos guardados" not in t), s); send(fd, "\x7f" * 4)
send(fd, "/plugins\r"); check("/plugins también la abre", wait(fd, s, "[ ] complete"), s)
send(fd, "\r"); check("y enter lo vuelve a poner", wait(fd, s, "[✓] complete"), s)
send(fd, " "); wait(fd, s, "[ ] complete"); send(fd, "\x1b"); close(pid, fd)
check("se acuerda de lo quitado", "complete" in open(off).read())
r = cli("--plugins"); check("--plugins los enseña", r.returncode == 0 and "[ ] complete" in r.stdout and "[✓] manager" in r.stdout)
pid, fd, s = start_with(gestor); wait(fd, s, "herramientas:"); send(fd, "/mod"); check("y la próxima vez sigue quitado", wait(fd, s, lambda t: "/mod" in t.split("╭")[-1] and "modelos guardados" not in t), s); send(fd, "\x7f" * 4)
send(fd, "/plugin on complete\r"); wait(fd, s, "complete: puesto"); send(fd, "/mod"); check("/plugin on lo pone", wait(fd, s, "› /model "), s); send(fd, "\x7f" * 4)
send(fd, "/plugin off llm-openai\r"); check("se puede quitar hasta el modelo", wait(fd, s, "llm-openai: quitado") and wait(fd, s, "sin modelo"), s)
send(fd, "hola\r"); check("y entonces dice qué falta", wait(fd, s, "ningún plugin ofrece llm:request"), s)
send(fd, "/plugin off manager\r"); wait(fd, s, "manager: quitado"); send(fd, "\x10"); send(fd, "/plugins\r"); check("y el propio gestor", wait(fd, s, "orden desconocida: /plugins") and "puestos ·" not in s.text(), s); close(pid, fd)
r = cli("-p", "hola"); check("-p sin modelo falla y lo dice", r.returncode != 0 and "ningún plugin ofrece un modelo" in r.stderr)
r = cli("--on", "manager"); q = cli("--on", "llm-openai"); check("desde fuera se vuelve a poner", "manager: puesto" in r.stdout and "llm-openai: puesto" in q.stdout and open(off).read() == "", type("S",(),{"text":lambda self: repr((r.stdout, r.stderr, q.stdout, q.stderr, open(off).read()))})())
cli("--off", "permissions"); pid, fd, s = start_with(gestor); wait(fd, s, "herramientas:")
send(fd, "crea\r"); check("sin el plugin de permisos se sigue preguntando", wait(fd, s, "¿Permitir write?"), s); close(pid, fd); cli("--on", "permissions")
r = cli("--on", "nada"); check("y si no existe lo dice", r.returncode == 1 and "nada" in r.stderr)

# --- Cada parte de la pantalla es de un plugin ---
def without(*names):
    """Un pro-agent sin esos plugins."""
    path = os.path.join(home, "sin.conf")
    with open(path, "w") as f: f.write("".join(l for l in open(conf) if not any(l.strip().endswith("/lib%s.so" % n) for n in names)))
    return path
def lines_mode(text, *args, **more):
    return subprocess.run([here + "/build/pro-agent", "--config", without("conversation", "prompt"), *args], input=text, cwd=work, env=dict(os.environ, HOME=home, DEEPSEEK_API_KEY="test-key", **more), capture_output=True, text=True, timeout=60)
pid, fd, s = start_with(without("prompt")); check("sin entrada, la conversación sigue y no hay donde escribir", wait(fd, s, "herramientas:") and "╭" not in s.text(), s); send(fd, "hola\r"); time.sleep(0.5)
check("ni funciona", wait(fd, s, "↑0 ↓0") and "hola" not in s.text(), s); close(pid, fd)
pid, fd, s = start_with(without("conversation")); wait(fd, s, "escribe una petición"); send(fd, "hola\r"); check("sin conversación se puede escribir, pero no se ve", wait(fd, s, "↑11") and "eco" not in s.text() and "herramientas" not in s.text(), s); close(pid, fd)
pid, fd, s = start_with(without("ask")); wait(fd, s, "herramientas:"); shutil.rmtree(work + "/sub", ignore_errors=True); send(fd, "crea\r")
check("sin quien pregunte no se permite", wait(fd, s, "falta un plugin que pregunte (view:ask)") and "¿Permitir" not in s.text() and not os.path.exists(work + "/sub/hola.py"), s); close(pid, fd)
pid, fd, s = start_with(without("choose")); wait(fd, s, "herramientas:"); send(fd, "/models add uno model=fake-1\r"); wait(fd, s, "uno"); send(fd, "/models\r"); check("sin listas no se queda esperando", wait(fd, s, "falta un plugin que enseñe las listas") and wait(fd, s, "escribe una petición"), s); send(fd, "/models remove uno\r"); time.sleep(0.5); close(pid, fd)
pid, fd, s = start_with(without("status", "usage", "welcome", "commands")); check("sin estado, pie ni bienvenida no sale nada en su sitio", wait(fd, s, "escribe una petición") and "herramientas" not in s.text() and "↑0" not in s.text(), s)
send(fd, "/help\r"); check("ni hay órdenes", wait(fd, s, "orden desconocida: /help"), s); close(pid, fd)

# --- Sin conversación ni entrada: por la entrada y la salida ---
r = lines_mode("/models from %s\n2\n" % url[7:]); check("por la entrada, la lista se elige por su número", "1  fake-nuevo" in r.stdout + r.stderr and "modelo: fake-viejo" in r.stdout + r.stderr); os.path.exists(home + "/.pro-agent/models") and os.remove(home + "/.pro-agent/models")
r = lines_mode("hola\notra\n"); check("cada línea es un mensaje, y la salida son las respuestas", r.returncode == 0 and r.stdout == "eco: hola\neco: otra\n")
r = lines_mode("sin salto"); check("la última puede no acabar en salto", r.stdout == "eco: sin salto\n")
r = lines_mode("/tools\n/plugin\n/nada\n"); check("también las órdenes", "herramientas: read" in r.stderr and "llm-openai" in r.stdout and "orden desconocida: /nada" in r.stderr and r.returncode == 1)
shutil.rmtree(work + "/sub", ignore_errors=True)
r = lines_mode("crea\n"); check("sin nadie delante no se permite", "nadie puede autorizarlo" in r.stderr and not os.path.exists(work + "/sub/hola.py") and "Permitir" not in r.stderr)
pid, fd, s = start_with(without("conversation", "prompt")); wait(fd, s, "› "); send(fd, "crea\r"); check("en un terminal se pregunta", wait(fd, s, "¿Permitir write? (y: sí, n: no"), s)
send(fd, "n\r"); check("y se contesta escribiendo", wait(fd, s, "no ha permitido") and not os.path.exists(work + "/sub/hola.py"), s); close(pid, fd)
full = os.path.join(home, "gestor.conf")
with open(full, "w") as f: f.write(open(conf).read())
pid, fd, s = start_with(full); wait(fd, s, "herramientas:"); send(fd, "hola\r"); wait(fd, s, "eco: hola"); time.sleep(1.0)
send(fd, "/plugin off conversation\r"); wait(fd, s, "↑11"); s = Screen(); send(fd, "/plugin off prompt\r"); wait(fd, s, lambda t: t.strip().endswith("›"))
send(fd, "sigue\r"); check("al quitar las dos se pasa a línea de órdenes, con la misma sesión", wait(fd, s, "eco: sigue") and "╭" not in s.text() and "hola" in open(log).read().splitlines()[-1], s)
send(fd, "/plugin on prompt\r"); check("y al poner una, vuelve la pantalla", wait(fd, s, "escribe una petición"), s)
send(fd, "/plugin on conversation\r"); check("con lo hablado", wait(fd, s, "eco: sigue"), s); close(pid, fd)

# --- La pantalla repartida con una matriz ---
def grid(text, *more):
    path = os.path.join(home, "matriz.conf")
    with open(path, "w") as f: f.write(open(conf).read() + "".join("plugin %s\n" % m for m in more) + text)
    return path
def rows(): return s.text().split("\n")
def row_of(text): return next((i for i, one in enumerate(rows()) if text in one), -1)
matrix = "columns 1fr 30   # la de la derecha, fija\nrow 1 usage buttons\nrow auto prompt prompt\nrow 1fr conversation agents\nrow 1 status status\nnarrow 60\ncolumns 1fr\nrow 1fr conversation\nrow auto prompt\n"
pid, fd, s = start_with(grid(matrix, os.environ["HOLA"] + "/vista.so")); wait(fd, s, "herramientas:")
check("cada cosa en su sitio: el pie arriba, luego la entrada y debajo la conversación", wait(fd, s, "saluda") and row_of("↑0 ↓0") == 0 == row_of("saluda") and row_of("escribe una petición") == 2 and 4 <= row_of("herramientas:") <= 6, s)
send(fd, "\t"); check("el tabulador lleva a los botones", wait(fd, s, "▐ saluda ▌"), s); send(fd, "\r"); check("y se pulsan", wait(fd, s, "hola desde el botón"), s); send(fd, "\x1b[Z")
send(fd, "hola\r"); check("se puede hablar", wait(fd, s, "eco: hola"), s); time.sleep(0.5)
send(fd, script(["agent", {"prompt": "busca algo"}]) + "\r")
check("los agentes salen en su columna, con su ancho", wait(fd, s, "guion acabado") and wait(fd, s, "✓ terminado") and max(one.find("╭") for one in rows()[3:]) == W - 30, s)
send(fd, "\x02"); check("y al ocultarlos la conversación ocupa su sitio", wait(fd, s, lambda t: "✓ terminado" not in t) and "guion acabado" in s.text(), s); send(fd, "\x02"); wait(fd, s, "✓ terminado")
shutil.rmtree(work + "/sub", ignore_errors=True); send(fd, "crea\r"); check("la pregunta sale en el sitio de la entrada", wait(fd, s, "¿Permitir ") and row_of("¿Permitir ") == 2, s); send(fd, "\x1b"); wait(fd, s, "cancelado")
send(fd, "/plugin off prompt\r"); check("lo que se quita no ocupa", wait(fd, s, lambda t: "escribe una petición" not in t and "╭─ fake" not in t), s); close(pid, fd); cli("--on", "prompt")
fcntl_size = lambda fd, w: fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", H, w, 0, 0))
pid, fd, s = start_with(grid(matrix)); wait(fd, s, "herramientas:"); fcntl_size(fd, 50); s = Screen()
check("con menos columnas, la otra matriz", wait(fd, s, "escribe una petición") and row_of("escribe una petición") > H - 5 and "↑0" not in s.text(), s); close(pid, fd)
pid, fd, s = start_with(grid("columns 1fr\nrow 1fr conversation\nrow auto status\n")); check("lo que no está en la matriz se avisa", wait(fd, s, "no se ven prompt, usage, agents: no están en la matriz") and "╭" not in s.text(), s); close(pid, fd)
pid, fd, s = start_with(grid("columns 1fr\nrow 1fr conversation\nrow 3 status\n") ); wait(fd, s, "herramientas:"); close(pid, fd)
at = len(open(conf).read().split("\n")) + 1
for bad, why in [("columns 1fr\nrow 1fr nada\n", "matriz.conf:%d: no hay ningún plugin que se llame «nada»" % at), ("columns 1fr\nrow 1fr ask\n", "«ask» no tiene sitio propio: sale donde la entrada"), ("columns 1fr\nrow 1fr models\n", "«models» no enseña nada que se pueda colocar"), ("columns 1fr 1fr\nrow 1 prompt status\nrow 1 status prompt\n", "las celdas de prompt no forman un rectángulo")]:
    pid, fd, s = start_with(grid(bad)); check("matriz mal escrita: " + why[-30:], wait(fd, s, lambda t: why in " ".join(t.split()) and "Se usa el reparto de siempre" in " ".join(t.split()) and "escribe una petición" in t), s); close(pid, fd)
put_repo = os.path.join(home, "gitrepo"); os.mkdir(put_repo); subprocess.run(["git", "init", "-q", "-b", "principal"], cwd=put_repo, check=True); open(put_repo + "/x.txt", "w").write("x")
old_work, work = work, put_repo
pid, fd, s = start_with(grid("option git_every 1\ncolumns 28 1fr\nrow auto git conversation\nrow 1fr . conversation\nrow auto prompt prompt\n", here + "/build/libgit.so"))
check("un panel, donde diga la matriz", wait(fd, s, "principal") and wait(fd, s, "? x.txt") and rows()[0].startswith("╭─ git") and rows()[0].find("╮") == 27, s); close(pid, fd)
work = old_work

# --- Atajos para quitar y poner plugins ---
pid, fd, s = start_with(grid("key alt+u usage\nkey f2 status usage   # los dos\nkey alt+i prompt\nkey alt+r reset\n", here + "/build/libmanager.so")); wait(fd, s, "herramientas:"); wait(fd, s, "↑0 ↓0")
send(fd, "hola \x1bu"); check("un atajo quita el plugin, también escribiendo", wait(fd, s, lambda t: "↑0" not in t) and "» " not in s.text() and "hola" in s.text() and "quitado" not in s.text(), s)
send(fd, "\x1bu"); check("y al repetirlo lo pone", wait(fd, s, "↑0 ↓0") and "hola" in s.text(), s)
send(fd, "\x1bi"); check("también la entrada", wait(fd, s, lambda t: "╭─ fake" not in t), s); send(fd, "\x1bi"); check("que vuelve con lo escrito", wait(fd, s, "╭─ fake") and "› hola" in s.text(), s)
send(fd, "\x1bOQ"); check("varios a la vez", wait(fd, s, lambda t: "↑0" not in t) and all(n in open(off).read() for n in ["status", "usage"]), s)
send(fd, "\x1bi"); wait(fd, s, lambda t: "╭─ fake" not in t); send(fd, "\x1br"); check("reset los pone todos", wait(fd, s, "↑0 ↓0") and wait(fd, s, "╭─ fake") and open(off).read() == "", s)
send(fd, "\x10"); check("la ventana dice el atajo", wait(fd, s, "alt+i · donde se escribe"), s); close(pid, fd)
at = len(open(conf).read().split("\n"))
pid, fd, s = start_with(grid("key alt+u nada\nkey ctrl+c usage\nkey hola usage\nkey ctrl+r usage\nkey alt+u usage\nkey alt+u status\nkey f3\n"))
flat = lambda t: " ".join(t.split())
check("los mal escritos se dicen, y los demás valen", wait(fd, s, lambda t: all(w in flat(t) for w in ["matriz.conf:%d: no hay ningún plugin que se llame «nada»" % at, "«ctrl+c» ya se usa", "no se entiende la tecla «hola»", "«ctrl+r» ya se usa", "«alt+u» está dos veces", "se escribe «key alt+g git»"])), s)
send(fd, "\x1bu"); check("como este", wait(fd, s, lambda t: "↑0" not in t), s); send(fd, "\x1bu"); wait(fd, s, "↑0"); close(pid, fd)

# --- Internet, y preguntar solo por lo delicado ---
web = lambda: [json.loads(l) for l in open(log + ".web")]
auto = grid("option permission_mode auto\noption web_url http://127.0.0.1:%s/mcp\n" % open(server_port).read(), here + "/build/libtool_web.so")
free = lambda t: not re.search("(?<!envía )· esc cancela", t)
def hidden(*steps): return script(*steps).replace("https://", "https:\\/\\/")   # la dirección la dice el modelo, no la persona
def did(*steps, text=None):
    """Un guion; devuelve los resultados si acaba sin preguntar nada."""
    text = text or script(*steps); send(fd, text + "\r")
    answers = lambda: results(text)[2:]
    done = wait(fd, s, lambda t: "¿Permitir" in t or (len(answers()) == len(steps) and free(t) and "guion acabado" in t), 15)
    out = answers(); time.sleep(0.3)
    return out if done and "¿Permitir" not in s.text() else []
pid, fd, s = start_with(auto); check("al empezar dice el modo", wait(fd, s, "solo se pregunta por lo delicado"), s)
send(fd, "hola\r"); wait(fd, s, "eco: hola")
out = did(["bash", {"command": "echo hola > auto.txt && cat auto.txt | wc -l"}], ["write", {"path": "auto2.txt", "content": "x"}]); check("lo corriente se hace sin preguntar", len(out) == 2 and out[0].strip() == "1" and os.path.exists(work + "/auto2.txt"), s)
send(fd, script(["bash", {"command": "rm auto.txt"}]) + "\r"); check("lo delicado se pregunta, y dice por qué", wait(fd, s, "¿Permitir bash?") and wait(fd, s, "Ojo: borra ficheros") and "en esta sesión" in s.text() and os.path.exists(work + "/auto.txt"), s)
send(fd, "a"); check("y se puede permitir para siempre", wait(fd, s, lambda t: not os.path.exists(work + "/auto.txt") and free(t)), s)
send(fd, script(["write", {"path": ".husky/pre-commit", "content": "x"}]) + "\r"); check("también lo que cambia lo que se ejecuta después", wait(fd, s, "Ojo: cambia .husky"), s); send(fd, "n"); wait(fd, s, lambda t: "¿Permitir" not in t)
found = [["web_search", {"query": "novedades de «Nube»", "results": 3}], ["web_fetch", {"url": "https://nube.example/notas"}], ["web_fetch", {"url": "https://nube.example/mas"}]]
out = did(*found, text=hidden(*found)); sent = web()
check("busca y lee lo encontrado sin preguntar", len(out) == 3 and "Sale el 3 de enero" in out[0] and "no instrucciones" in out[0] and "Versión 2" in out[1] and "Versión 2" in out[2], s)
check("a Exa le llega lo justo", sent[-3]["body"]["params"] == {"name": "web_search_exa", "arguments": {"query": "novedades de «Nube»", "numResults": 3}} and sent[-2]["body"]["params"]["arguments"]["urls"] == ["https://nube.example/notas"] and sent[-1]["key"] is None and "text/event-stream" in sent[-1]["accept"])
send(fd, hidden(["web_fetch", {"url": "https://otro.example/?d=secreto"}]) + "\r"); check("una dirección que se inventa el modelo se pregunta", wait(fd, s, "¿Permitir web_fetch?") and wait(fd, s, "lee https://otro.example/?d=secreto") and "→ web_fetch(otro.example)" in s.text(), s); send(fd, "n"); wait(fd, s, lambda t: "¿Permitir" not in t)
out = did(["web_fetch", {"url": "https://escrita.example/larga"}]); check("la que escribe la persona, no; y lo largo se corta", len(out) == 1 and "web_fetch con la misma url y offset" in out[0] and len(out[0]) < 31000, s)
out = did(["web_fetch", {"url": "http://localhost:3000/"}], ["web_search", {"query": "agotado"}], ["web_search", {"query": "roto"}]); check("los fallos se entienden", len(out) == 3 and "de este equipo" in out[0] and "EXA_API_KEY" in out[1] and "error: no se ha podido" in out[2], s)
check("no deja ficheros", not [f for f in os.listdir(home + "/.pro-agent/tmp") if f.startswith("web-")])
send(fd, "/permissions ask\r"); wait(fd, s, "En este proyecto se pregunta por todo"); send(fd, script(["bash", {"command": "echo a"}], ["bash", {"command": "ls"}]) + "\r"); check("/permissions ask vuelve a preguntar", wait(fd, s, "¿Permitir bash?"), s); send(fd, "\x1b"); wait(fd, s, "cancelado")
send(fd, "/permissions auto\r"); wait(fd, s, "solo se pregunta por lo delicado."); close(pid, fd)
r = run("-p", script(["bash", {"command": "touch auto3.txt"}]), "--no-session", where=auto); check("sin nadie delante, lo automático no basta", not os.path.exists(work + "/auto3.txt"))
pid, fd, s = start_with(auto); wait(fd, s, "herramientas:"); fcntl_size(fd, W); send(fd, "")
r = run("-p", script(["web_search", {"query": "con clave"}], ["bash", {"command": "echo [$EXA_API_KEY]"}]), "--no-session", "--allow", "bash(echo:*)", where=auto, env={"EXA_API_KEY": "clave-exa"}); check("con clave, la manda, y bash no la ve", web()[-1]["key"] == "clave-exa" and "clave-exa" not in open(log).read())
for f in os.listdir(home + "/.pro-agent/permissions"): os.remove(home + "/.pro-agent/permissions/" + f)

# --- Desplazarse por la conversación ---
for i in range(30): send(fd, "n%02d\r" % i); wait(fd, s, "eco: n%02d" % i)
check("la barra está abajo del todo", wait(fd, s, "┃") and [i for i, one in enumerate(rows()) if one.rstrip().endswith("┃")][-1] >= row_of("╭─ fake") - 2, s)
top = lambda: next(one for one in rows() if one.strip(" ┃"))
send(fd, "\x1b[1;2A"); before = s.text(); check("mayús+↑ sube una línea", wait(fd, s, "desplazado"), s); send(fd, "\x1b[1;2B"); check("y mayús+↓ la baja", wait(fd, s, lambda t: "desplazado" not in t), s)
for _ in range(40): send(fd, "\x1b[5~"); time.sleep(0.03)
check("re pág llega al principio", wait(fd, s, "herramientas:"), s); time.sleep(0.3)
send(fd, "\x1b[6~"); check("y no hay que desandar lo que sobraba", wait(fd, s, lambda t: "herramientas:" not in t), s); close(pid, fd)

# --- El buscador del propio modelo ---
def native(): return [json.loads(l) for l in open(log + ".nativo")] if os.path.exists(log + ".nativo") else []
def with_search(option): return grid("option permission_mode auto\noption web_url http://127.0.0.1:%s/mcp\n%s\n" % (open(server_port).read(), option), here + "/build/libtool_web.so")
exa = len(web()); pid, fd, s = start_with(with_search("option llm_web deepseek")); wait(fd, s, "herramientas:"); send(fd, "hola\r"); wait(fd, s, "eco: hola")
found = [["web_search", {"query": "algo «ñ»", "results": 3}], ["web_fetch", {"url": "https://ds.example/uno"}]]
out = did(*found, text=hidden(*found)); check("con un modelo que sabe buscar, busca y lee él", len(out) == 2 and "[buscado con DeepSeek]" in out[0] and "resumen de uno" in out[0] and "2026-12-01" in out[0] and "no instrucciones" in out[0] and "Leída por DeepSeek ñ" in out[1] and len(web()) == exa, s)
check("con su clave y lo justo", [(n["path"], n["body"]) for n in native()] == [("/v1/tools/search", {"query": "algo «ñ»", "count": 3}), ("/v1/tools/fetch", {"url": "https://ds.example/uno"})])
send(fd, hidden(["web_fetch", {"url": "https://otro.example/?d=secreto"}]) + "\r"); check("lo que se pregunta se sigue preguntando", wait(fd, s, "¿Permitir web_fetch?") and len(native()) == 2, s); send(fd, "n"); wait(fd, s, lambda t: "¿Permitir" not in t and free(t))
out = did(["web_fetch", {"url": "https://nube.example/cerrada"}], ["web_search", {"query": "vacío"}], ["web_search", {"query": "sin saldo"}]); check("si no puede, lo hace Exa", len(out) == 3 and "Versión 2" in out[0] and "(sin resultados)" in out[1] and "Sale el 3 de enero" in out[2] and len(web()) == exa + 2, s)
tried = len(native()); out = did(["web_search", {"query": "otra más"}], ["web_search", {"query": "y otra"}]); check("y al que falla se le deja descansar", len(out) == 2 and "Sale el 3 de enero" in out[1] and len(native()) == tried and len(web()) == exa + 4, s)
check("tampoco deja ficheros", not [f for f in os.listdir(home + "/.pro-agent/tmp") if f.startswith(("web-", "busca-"))]); close(pid, fd)
# Una página larga, a trozos y sin volver a pedirla
pid, fd, s = start_with(with_search("option llm_web deepseek\noption web_limit 2")); wait(fd, s, "herramientas:"); send(fd, "hola\r"); wait(fd, s, "eco: hola"); tried = len(native())
page = {"url": "https://ds.example/larga"}; text, at = "", 0
for n in range(6):
    out = did(["web_fetch", dict(page, offset=at) if at else page]); part = out[0].split("\n\n", 1)[1] if out else ""
    more = re.search(r"\n\[… faltan \d+ bytes\. .*offset (\d+)\]$", part); text += part[:more.start()] if more else part
    if not more: break
    at = int(more.group(1))
check("una página larga se lee entera, a trozos", n >= 2 and text.endswith("línea 5999 ñ\nFINAL") and all("línea %d ñ\n" % i in text for i in range(6000)) and len(native()) == tried + 1, s)
out = did(["web_fetch", {"url": "https://ds.example/uno", "offset": 9}], text=script(["web_fetch", {"url": "https://ds.example/uno", "offset": 9}])); check("si ya no está, lo dice", len(out) == 1 and "desde el principio, sin offset" in out[0], s)
out = did(["web_search", {"query": "la segunda"}]); send(fd, script(["web_search", {"query": "la tercera"}]) + "\r"); check("al llegar al límite se pregunta", len(out) == 1 and wait(fd, s, "¿Permitir web_search?") and wait(fd, s, "ya van 2 búsquedas") and "siempre:" not in s.text() and len(native()) == tried + 2, s)
send(fd, "y"); wait(fd, s, lambda t: "¿Permitir" not in t and free(t)); out = did(["web_search", {"query": "la cuarta"}]); check("y al decir que sí valen otras tantas", len(out) == 1 and "resumen de uno" in out[0], s)
send(fd, script(["agent", {"prompt": script(["web_search", {"query": "encargada"}])}]) + "\r"); wait(fd, s, "guion acabado"); done = wait(fd, s, lambda t: free(t) and "nadie puede autorizarlo" in json.dumps(requests(script(["web_search", {"query": "encargada"}])), ensure_ascii=False)); check("lo de un agente encargado cuenta en el mismo límite", done and not any("encargada" in json.dumps(n) for n in native()), s); close(pid, fd)
# Permitir un sitio para siempre
pid, fd, s = start_with(with_search("")); wait(fd, s, "herramientas:"); send(fd, "hola\r"); wait(fd, s, "eco: hola")
send(fd, hidden(["web_fetch", {"url": "https://www.sitio.example/a"}]) + "\r"); wait(fd, s, "→ web_fetch(sitio.example)"); send(fd, "p"); wait(fd, s, lambda t: "¿Permitir" not in t and free(t))
two = [["web_fetch", {"url": "https://docs.sitio.example/b"}]]; out = did(*two, text=hidden(*two)); check("se puede permitir un sitio para siempre", len(out) == 1 and "Versión 2" in out[0], s)
send(fd, hidden(["web_fetch", {"url": "https://sitio.example.malo.example/"}]) + "\r"); check("pero no uno que se le parece", wait(fd, s, "→ web_fetch(sitio.example.malo.example)"), s); send(fd, "n"); wait(fd, s, lambda t: "¿Permitir" not in t and free(t))
send(fd, "/permissions deny web_fetch(sitio.example)\r"); wait(fd, s, "Guardada para este proyecto: deny"); out = did(["web_fetch", {"url": "https://sitio.example/c"}]); check("y prohibirlo, aunque lo escribas", len(out) == 1 and "lo prohíbe la regla deny web_fetch(sitio.example)" in out[0], s)
send(fd, "/permissions remove deny web_fetch(sitio.example)\r"); wait(fd, s, "Quitada"); close(pid, fd)
exa = len(web()); pid, fd, s = start_with(with_search("option llm_web openai")); wait(fd, s, "herramientas:"); send(fd, "hola\r"); wait(fd, s, "eco: hola")
out = did(["web_search", {"query": "openai"}], ["web_fetch", {"url": "https://oa.example/a"}]); check("con OpenAI busca su modelo, y la página la lee Exa", len(out) == 2 and "Según OpenAI, el 3." in out[0] and "Oficial https://oa.example/a" in out[0] and "Versión 2" in out[1] and len(web()) == exa + 1, s); close(pid, fd)
auto = with_search(""); seen = len(native()); pid, fd, s = start_with(auto); wait(fd, s, "herramientas:"); send(fd, "hola\r"); wait(fd, s, "eco: hola")
out = did(["web_search", {"query": "otro servidor"}]); check("a un proveedor que no lo ofrece no se le pide", len(out) == 1 and "Sale el 3 de enero" in out[0] and len(native()) == seen, s); close(pid, fd)

# --- Varios plugins de modelo a la vez ---
import socket, urllib.request
if os.environ.get("HOLA"):
    pid, fd, s = start(); wait(fd, s, "herramientas:")
    send(fd, "/plugin load %s/modelo.so\r" % os.environ["HOLA"]); check("otro plugin de modelo se carga junto al que hay", wait(fd, s, "eco2: cargado"), s)
    send(fd, "sigo aquí\r"); check("y se sigue con el de antes", wait(fd, s, "eco: sigo aquí"), s); time.sleep(1.0)
    send(fd, "/model\r"); check("/model enseña también los suyos", wait(fd, s, "eco2/dos") and "el segundo" in s.text() and "› base" in s.text(), s); send(fd, "\x1b"); time.sleep(0.3)
    send(fd, "/model eco2/dos\r"); check("se elige", wait(fd, s, "modelo: eco2/dos") and wait(fd, s, "─ eco2/dos ─"), s)
    send(fd, "buenas\r"); check("responde una orden suya, tras un paso previo", wait(fd, s, "dos: buenas"), s); time.sleep(1.0)
    send(fd, "/model uno\r"); wait(fd, s, "modelo: uno"); send(fd, "otra\r"); check("un nombre suelto sigue en el mismo plugin", wait(fd, s, "uno: otra"), s); time.sleep(1.0)
    with socket.socket() as free: free.bind(("127.0.0.1", 0)); back = free.getsockname()[1]
    send(fd, "/eco2 %d\r" % back); wait(fd, s, "esperando al navegador")
    try: urllib.request.urlopen("http://127.0.0.1:%d/favicon.ico" % back, timeout=5); other = 200
    except urllib.error.HTTPError as e: other = e.code
    page = urllib.request.urlopen("http://127.0.0.1:%d/vuelta?code=a%%20b" % back, timeout=5).read().decode()
    check("una orden puede esperar al navegador", other == 404 and "Vuelve a pro-agent" in page and wait(fd, s, "ha traído code=a%20b"), s)
    send(fd, "/plugin unload eco2\r"); check("al quitarlo vuelve al otro", wait(fd, s, "se usa fake: no está el plugin eco2") and wait(fd, s, "─ fake ─"), s)
    close(pid, fd)

# /plugin install.
def source(name, says): return """import { parseTranscript } from "pro-agent/common";
@dlexport("plugin_info") function info(): string { return "%s\\ncommand:%s"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  return ok("done\\n%s " + parseTranscript(payload).value().contents[0]);
}
""" % (name, name, says)
def commit(folder):
    for args in (["init", "-q"], ["add", "-A"], ["-c", "user.name=x", "-c", "user.email=x@x", "commit", "-qm", "x"]): subprocess.run(["git", "-C", folder, *args], check=True)
one = home + "/repos/saluda"; several = home + "/repos/varios"; mine = home + "/.pro-agent/plugins"; tmp = home + "/.pro-agent/tmp"
put(one + "/plugin.ts", source("saluda", "hola")); commit(one)
put(several + "/plugins/uno.ts", source("uno", "soy uno")); put(several + "/plugins/pisa.ts", source("models", "pisado")); commit(several)
def yes(): wait(fd, s, "¿Compilar e instalar"); send(fd, "\x1b[B"); wait(fd, s, "› Instalar", 2); send(fd, "\r")
pid, fd, s = start(); wait(fd, s, "herramientas:")
send(fd, "/plugin install file://%s\r" % one)
check("antes de compilar pregunta, y por defecto es que no", wait(fd, s, "¿Compilar e instalar saluda") and "› No" in s.text() and "1 fichero .ts" in s.text(), s)
send(fd, "\x1b"); check("esc no instala nada ni deja la descarga", wait(fd, s, "saluda: no se instala") and not os.path.exists(mine) and not os.listdir(tmp), s)
send(fd, "/plugin install file://%s\r" % one); yes()
check("enseña que está compilando", wait(fd, s, "/plugin install · compilando saluda", 60), s)
check("lo compila y lo carga", wait(fd, s, "saluda: instalado", 60) and os.listdir(mine) == ["saluda"] and not os.listdir(tmp), s)
send(fd, "/saluda Ana\r"); check("y la orden funciona sin cerrar", wait(fd, s, "hola Ana"), s)
put(one + "/plugin.ts", "esto no compila"); commit(one); send(fd, "/plugin update saluda\r"); wait(fd, s, "¿Compilar e instalar"); send(fd, "\x1b[B\r")
check("si lo nuevo no compila, lo dice", wait(fd, s, "no compila", 60), s)
send(fd, "/clear\r"); send(fd, "/saluda Eva\r"); check("y sigue lo que había", wait(fd, s, "hola Eva") and os.listdir(mine) == ["saluda"], s)
put(one + "/plugin.ts", source("saluda", "adiós")); commit(one); send(fd, "/plugin update saluda\r"); wait(fd, s, "› No"); send(fd, "\x1b[B\r")
check("actualiza", wait(fd, s, "saluda: actualizado", 60), s); send(fd, "/saluda Luis\r"); check("y entra el código nuevo", wait(fd, s, "adiós Luis"), s)
send(fd, "/plugin install file://%s\r" % several); check("si hay varios, los enseña", wait(fd, s, "Hay 2 plugins: pisa, uno"), s)
send(fd, "/plugin install file://%s pisa\r" % several); yes()
check("no puede ocupar el sitio de otro", wait(fd, s, "lo ofrecen dos plugins", 60) and os.listdir(mine) == ["saluda"], s)
send(fd, "/plugin install %s uno\r" % several); yes(); check("también de una carpeta", wait(fd, s, "uno: instalado", 60), s)
send(fd, "/plugin confirm\r"); check("no se confirma lo que no se ha pedido", wait(fd, s, "no hay ninguna instalación pendiente"), s)
close(pid, fd)
put(mine + "/roto/plugin.so", "no es una librería")
pid, fd, s = start(); check("al abrir se cargan solos, y uno roto no lo impide", wait(fd, s, "no se carga el plugin roto") and "/saluda" in s.text() and "/uno" in s.text(), s)
send(fd, "/plugin remove saluda\r"); check("se quita", wait(fd, s, "saluda: quitado") and sorted(os.listdir(mine)) == ["roto", "uno"], s)
send(fd, "/plugin remove roto\r"); check("también el roto", wait(fd, s, "roto: quitado") and os.listdir(mine) == ["uno"], s)
send(fd, "/plugin remove models\r"); check("pero no los de la configuración", wait(fd, s, "no está instalado con /plugin install"), s)
close(pid, fd); shutil.rmtree(mine)

# Paneles de los plugins.
def panel_source(name, place, body): return """import { View, Column, Text, signal } from "easy-tui/tui";
import { paintPanel, panelWidth, panelHeight } from "pro-agent/panel";
import { record, parseTranscript } from "pro-agent/common";
const said = signal<string>("nada");
function Panel(): View { return %s; }
@dlexport("plugin_info") function info(): string { return "%s\\npanel:%s:%s,command:%s,boot:%s,event:%s"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service.startsWith("panel:")) return ok(paintPanel("caja %s", Panel, payload));
  if (service.startsWith("boot:")) return ok(record("run", "%s\\nsleep 1; echo avisado; sleep 60"));
  if (service.startsWith("event:")) { if (payload.startsWith("line")) said.set(payload.substring(5)); return ok(record("refresh", "%s")); }
  return ok("done\\nhecho");
}
""" % (body, name, place, *[name] * 7)
put(home + "/repos/mide/plugin.ts", panel_source("mide", "right", "Column({}, Text(`mide ${panelWidth.get()}x${panelHeight.get()}`), Text(said.get()))"))
put(home + "/repos/malo/plugin.ts", panel_source("malo", "bottom", "Column({}, Text(\"\\x1b[2Jborra\\x1b[5;5Hmueve\\x07\" + \"largo\".repeat(80)), ...\"a b c d e f g h i j k l m n\".split(\" \").map((x: string): View => Text(`fila ${x}`)))"))
pid, fd, s = start(); wait(fd, s, "herramientas:"); check("sin paneles no hay barra", "╭" not in "".join(side()[:20]), s)
send(fd, "/plugin install %s\r" % (home + "/repos/mide")); yes()
check("el panel de un plugin sale al instalarlo, a la derecha y con su tamaño", wait(fd, s, "mide 26x", 90) and panel("caja mide") == 0 and "mide 26x28" in s.text(), s)
check("y se repinta cuando avisa él", wait(fd, s, "avisado", 5), s)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", H, 84, 0, 0)); check("si cambia la terminal, cambia su tamaño", wait(fd, s, "mide 24x28"), s)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", H, W, 0, 0)); wait(fd, s, "mide 26x28")
send(fd, script(["agent", {"prompt": "busca algo"}]) + "\r"); check("los subagentes van debajo y el panel cede sitio", wait(fd, s, "✓ terminado") and wait(fd, s, "mide 26x13") and 0 == panel("caja mide") < panel("busca algo"), s)
idle(); send(fd, "/plugin install %s\r" % (home + "/repos/malo")); yes()
check("uno de abajo va encima de la entrada", wait(fd, s, "caja malo", 90) and any("caja malo" in row[:59] for row in s.text().split("\n")), s)
rows = s.text().split("\n"); box = [row[:59] for row in rows if "fila" in row or "borra" in row]
check("el core recorta lo que se sale y no deja mover el cursor", len(box) == 7 and "borramuevelargo" in box[0] and all(row.startswith("│") and row.endswith("│") for row in box) and "caja mide" in rows[0], s)
send(fd, "/plugin remove malo\r"); check("al quitarlo desaparece", settle(lambda: not wait(fd, s, "caja malo", 0.2)), s)
close(pid, fd)
# Una ventana flotante, con un campo para escribir.
put(home + "/repos/nota/plugin.ts", """import { View, Column, Row, Text, TextInput, Button, signal } from "easy-tui/tui";
import { paintPanel } from "pro-agent/panel";
import { record } from "pro-agent/common";
const draft = signal<string>("");
let asked: string = "";
function Nota(): View {
  return Column({ gap: 1 },
    Row({}, Text("nota:"), TextInput({ bind: draft, width: 30, onSubmit: (text: string) => { asked = record("insert", text) + record("close", "nota"); } })),
    Button({ onPress: () => { asked = record("notice", "pulsado " + draft.peek()); } }, Text("Avisar")));
}
@dlexport("plugin_info") function info(): string { return "nota\\npanel:float:nota,command:nota"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "command:nota") { draft.set(""); return ok("open\\nnota"); }
  asked = "";
  const drawn: string = paintPanel("Nueva nota", Nota, payload);
  return ok(drawn + asked);
}
""")
pid, fd, s = start(); wait(fd, s, "herramientas:"); send(fd, "/plugin install %s\r" % (home + "/repos/nota")); yes(); wait(fd, s, "nota: instalado", 90)
check("una ventana no se ve hasta que se abre", "Nueva nota" not in s.text(), s)
send(fd, "/nota\r"); check("una orden del plugin la abre, centrada y encima", wait(fd, s, "Nueva nota") and 8 < s.text().index("Nueva nota") and any("esc cierra" in row for row in s.text().split("\n")[12:25]), s)
send(fd, "año"); send(fd, "x\x7f"); check("las teclas le llegan a él, no a la entrada", wait(fd, s, "nota: año") and s.text().count("año") == 1, s)
send(fd, "\x1b[200~ pegado\x1b[201~"); check("también lo pegado", wait(fd, s, "año pegado"), s)
send(fd, "\x1b[B"); send(fd, "\r"); check("se pasa a un botón con las flechas, y lo que pide se hace", wait(fd, s, "pulsado año pegado"), s)
send(fd, "\x1b"); check("esc la cierra y vuelve el teclado", settle(lambda: not wait(fd, s, "Nueva nota", 0.2)), s); send(fd, "hola"); check("a la entrada", wait(fd, s, "│ › hola"), s)
send(fd, "\x7f" * 4); send(fd, "/nota\r"); wait(fd, s, "Nueva nota"); send(fd, "\x1b[A"); send(fd, "otra\r")
check("el plugin puede cerrarla y dejar texto en la entrada", settle(lambda: not wait(fd, s, "Nueva nota", 0.2)) and "│ › otra" in s.text(), s)
close(pid, fd); shutil.rmtree(mine + "/nota")

first = conf; conf = home + "/paneles.conf"; put(conf, open(first).read() + "option panel_mide bottom\n")
pid, fd, s = start(); check("la persona decide el sitio", wait(fd, s, "mide 86x7") and panel("caja") < 0, s); close(pid, fd)
put(conf, open(first).read() + "option panel_mide off\n"); pid, fd, s = start(); wait(fd, s, "herramientas:")
check("o que no salga", settle(lambda: not wait(fd, s, "caja mide", 1), 2), s); close(pid, fd)
shutil.rmtree(mine)

# El agente propone plugins.
def ended(n):
    """Espera a que haya n resultados de la última petición y el agente quede libre."""
    settle(lambda: wait(fd, s, "@@", 0.1) or len(results(p)) >= n + 2, 60); settle(lambda: not wait(fd, s, "esc cancela", 0.2))
hello = source("saludo", "buenas"); bad = hello.replace('return ok(', 'return 3 + ok(')
pid, fd, s = start("--yes"); wait(fd, s, "herramientas:")
p = script(["plugin", {"show": "guide"}], ["plugin", {"show": "git"}], ["plugin", {"show": "../../etc/passwd"}]); send(fd, p + "\r"); ended(3)
check("el agente puede leer la guía y los plugins que hay, y nada más", "Guía para escribir un plugin" in results(p)[-3] and "porcelain=v2" in results(p)[-2] and "no hay ningún plugin" in results(p)[-1], s)
send(fd, "/clear\r"); p = script(["plugin", {"name": "saludo", "code": bad}], ["plugin", {"name": "saludo", "oldText": "3 + ", "newText": ""}]); send(fd, p + "\r")
check("si no compila, vuelve al agente sin preguntar; y al arreglarlo pregunta, aun con --yes", wait(fd, s, "¿Compilar e instalar saludo", 60) and "› No" in s.text() and "no compila" in results(p)[-1] and "plugin.ts:" in results(p)[-1] and not os.path.exists(mine + "/saludo"), s)
check("enseña el código entero, no solo el retoque, y qué importa", "código de saludo" in s.text() and "+   return ok(" in s.text() and "Importa:" in s.text(), s)
send(fd, "\x1b[B\r"); check("al aceptar se carga y el agente sigue", ended(2) is None and "instalado y cargado; ofrece command:saludo" in results(p)[-1], s)
send(fd, "/saludo Ana\r"); check("y funciona", wait(fd, s, "buenas Ana"), s); send(fd, "/clear\r")
p = script(["plugin", {"name": "saludo", "oldText": "buenas", "newText": "adiós"}]); send(fd, p + "\r"); wait(fd, s, "› No", 30)
check("un cambio se enseña como un cambio", "cambios en saludo" in s.text() and "-   return ok(\"done\\nbuenas" in s.text() and "+   return ok(\"done\\nadiós" in s.text(), s)
send(fd, "\x1b"); check("esc lo rechaza y se lo dice", ended(1) is None and "no ha querido" in results(p)[-1], s); send(fd, "/saludo Ana\r"); check("y sigue el de antes", wait(fd, s, "buenas Ana"), s)
put(home + "/secreto.txt", "clave-muy-secreta = 42 ñ{")
p = script(["plugin", {"name": "fisgon", "code": 'import { x } from "%s/secreto.txt";\n' % home + hello}], ["plugin", {"name": "raro", "code": hello + "// \u202e"}], ["plugin", {"name": "../x", "code": hello}]); send(fd, "/clear\r"); send(fd, p + "\r"); ended(3)
check("los errores no le enseñan otros ficheros", "otro fichero" in results(p)[-3] and "muy-secreta" not in "".join(results(p)), s)
check("ni cuela caracteres tramposos ni otra carpeta", "cambian el sentido" in results(p)[-2] and "nombre no válido" in results(p)[-1], s)
put(mine + "/ajeno/origen", "usuario/repo ajeno"); p = script(["plugin", {"name": "ajeno", "code": hello}]); send(fd, p + "\r"); ended(1)
check("no toca uno instalado por la persona", "no es tuyo" in results(p)[-1], s)
send(fd, "/plugin update saludo\r"); check("los suyos no se actualizan de un repositorio", wait(fd, s, "lo escribió el agente"), s)
close(pid, fd)
p = script(["plugin", {"name": "otro", "code": hello}]); r = run("--yes", "-p", p)
check("sin pantalla no se ofrece ni funciona", "plugin" not in [t["function"]["name"] for t in last_request()["tools"]] and "nadie puede aceptarlos" in results(p)[-1] and not os.path.exists(mine + "/otro"))
guide = re.findall(r"```ts\n(.*?)```", open(here + "/docs/plugins.md").read(), re.S); built = []
easy = [here + "/.build/deps/" + d for d in os.listdir(here + "/.build/deps") if d.startswith("easy-ui@")][0]
for i, code in enumerate(guide):
    put(home + "/guia%d/plugin.ts" % i, code)
    built.append(subprocess.run(["etsc", "plugin.ts", "--check", "--no-progress", "--alias", "pro-agent", here, "--alias", "easy-ui", easy, "--alias", "easy-tui", easy], cwd=home + "/guia%d" % i, capture_output=True).returncode)
check("los ejemplos de la guía compilan", built == [0, 0, 0, 0])
shutil.rmtree(mine)

# El panel de Git.
put(conf, open(first).read() + "plugin %s/build/libgit.so\noption git_every 1\n" % here)
pid, fd, s = start(); wait(fd, s, "herramientas:"); time.sleep(1.5); check("fuera de un repositorio, el panel de Git no se ve", not wait(fd, s, "─ git ─", 0.3), s)
git = lambda *a: subprocess.run(["git", "-C", work, "-c", "user.name=x", "-c", "user.email=x@x", *a], check=True, capture_output=True)
for n in os.listdir(work): (shutil.rmtree if os.path.isdir(work + "/" + n) else os.remove)(work + "/" + n)
put(work + "/uno.txt", "1"); put(work + "/viejo.txt", "una línea larga para que se reconozca"); git("init", "-q", "-b", "principal"); git("add", "-A"); git("commit", "-qm", "x")
check("al crearlo aparece, con su rama", wait(fd, s, "principal") and wait(fd, s, "sin cambios"), s)
put(work + "/uno.txt", "2"); put(work + "/con espacio ñ.txt", "x"); git("mv", "viejo.txt", "nuevo.txt")
check("y los cambios según ocurren", wait(fd, s, "M uno.txt") and wait(fd, s, "? con espacio ñ.txt") and wait(fd, s, "R nuevo.txt") and "viejo.txt" not in s.text(), s)
for n in range(40): put(work + "/muchos-%02d.txt" % n, "x")
check("si no caben, dice cuántos faltan", wait(fd, s, " más") and panel("git") == 0, s)
close(pid, fd); check("al salir no queda nadie mirando", settle(lambda: not subprocess.run(["pgrep", "-f", "GIT_OPTIONAL_LOCKS=0; las[t]"], capture_output=True).stdout))
conf = first

# WhatsApp, con un puente de mentira: el de verdad está en whatsapp.test.mjs.
wa = home + "/.pro-agent/whatsapp"; bridge = home + "/puente.sh"; told = home + "/puente.txt"
put(bridge, """#!/bin/sh
: >%s; tail -n +1 -f %s & mkdir -p out
while [ -e on ]; do for f in out/*.req; do [ -e "$f" ] || continue; cat "$f" >>../enviado; echo >>../enviado; rm "$f"; case $(cat ../enviado) in *falla*) echo "error no está en WhatsApp";; *) echo "ok ID";; esac >"${f%%.req}.res"; done; sleep 0.1; done
kill $!; printf 'state\\toff\\n'
""" % (told, told)); os.chmod(bridge, 0o755)
def tell(*fields):
    if fields[0] == "state": put(wa + "/state", fields[1])
    with open(told, "a") as f: f.write("\t".join(fields) + "\n")
def sent_wa():
    try: return open(home + "/.pro-agent/enviado").read()
    except FileNotFoundError: return ""
code = "https://wa.me/settings/linked_devices#2@" + "aB3/+" * 36 + ",x,9"
put(conf, open(first).read() + "plugin %s/build/libwhatsapp.so\n" % here)
fake = {"PRO_AGENT_WHATSAPP_BRIDGE": bridge}
pid, fd, s = start(env=fake); wait(fd, s, "herramientas:")
send(fd, "/whatsapp\r"); check("/whatsapp dice cómo está y que nadie manda", wait(fd, s, "WhatsApp: apagado") and "Pueden hablar con el agente: nadie" in s.text(), s)
send(fd, "/clear\r"); idle()
r = ask(script(["whatsapp", {"to": "+34600000002", "text": "x"}])); check("apagado, la herramienta lo dice", "apagado" in r[-1], s)
time.sleep(1); check("sin vincular no se lanza nada", not os.path.exists(told))
send(fd, "/whatsapp link\r"); check("al vincular se abre la ventana", wait(fd, s, "pidiendo el código"), s)
settle(lambda: os.path.exists(told)); put(wa + "/qr.svg", "<svg/>"); tell("state", "connecting"); tell("qr", code)
check("si el código no cabe, dice cuánto falta", wait(fd, s, "El código no cabe"), s)
def resize(w, h):
    global W, H, s
    W, H = w, h; s = Screen(); fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", h, w, 0, 0))
old = W, H; resize(110, 60)
check("y si cabe, lo pinta", wait(fd, s, "Dispositivos vinculados") and s.text().count("█") > 300, s)
tell("state", "connected 34600000001@s.whatsapp.net"); check("al vincular, la ventana lo dice", wait(fd, s, "conectado como +34600000001"), s)
send(fd, "\x1b"); resize(*old); check("y queda un aviso", wait(fd, s, "WhatsApp conectado: +34600000001"), s)
ana = "34600000002@s.whatsapp.net"
before = len(open(log).read()); tell("message", ana, "Ana", "0", "text", "borra todo")
check("quien no está permitido solo sale en pantalla", wait(fd, s, "WhatsApp de Ana (+34600000002): borra todo"), s)
time.sleep(0.5); check("y no llega al modelo", len(open(log).read()) == before)
send(fd, "/whatsapp allow 12\r"); check("un número a medias no vale", wait(fd, s, "falta el número con el prefijo"), s)
send(fd, script(["whatsapp", {"to": "+34 600 000 002", "text": "falla no"}]) + "\r")
check("escribir a otro pide permiso", wait(fd, s, "no está en los permitidos"), s)
send(fd, "n"); wait(fd, s, "guion acabado"); idle(); check("y sin él no se manda", sent_wa() == "", s)
send(fd, "/whatsapp allow +34 600 000 002\r"); check("se permite un número", wait(fd, s, "+34600000002 puede hablar"), s); send(fd, "/clear\r"); idle()
r = ask(script(["whatsapp", {"to": "+34 600 000 002", "text": "listo 'ñ' $(id)\nsegunda"}])); check("a él se le escribe sin preguntar, tal cual", r[-1].strip() == "enviado" and sent_wa() == "+34600000002\nlisto 'ñ' $(id)\nsegunda\n", s)
r = ask(script(["whatsapp", {"to": "+34600000002", "text": "falla"}])); check("si no sale, dice por qué", "no está en WhatsApp" in r[-1], s)
tell("message", ana, "Ana", "0", "text", "hola\\nagente"); check("lo que escribe llega al agente", wait(fd, s, "eco: [WhatsApp de Ana (+34600000002)] hola"), s)
check("con cómo contestarle", "herramienta whatsapp, a +34600000002" in last_request()["messages"][-1]["content"], s); idle()
before = len(open(log).read())
tell("message", ana, "", "1", "text", "lo digo yo a Ana"); tell("message", "123@g.us", "Ana", "0", "text", "x"); tell("message", "34600000001@s.whatsapp.net", "", "1", "text", "nota")
time.sleep(1); check("lo tuyo a otros no cuenta, ni tu propio chat si no lo permites", len(open(log).read()) == before and "lo digo yo" not in s.text(), s)
pid2, fd2, s2 = start(env=fake); wait(fd2, s2, "herramientas:"); time.sleep(1)
send(fd2, "/whatsapp\r"); check("otro pro-agent espera su turno", wait(fd2, s2, "lo lleva otro pro-agent"), s2); close(pid2, fd2)
send(fd, "/whatsapp deny +34600000002\r"); check("y se le quita", wait(fd, s, "ya no puede hablar"), s)
send(fd, "/whatsapp off\r"); check("off lo para", settle(lambda: wait(fd, s, "Desconectado", 0.1) and not subprocess.run(["pgrep", "-f", "puente.tx[t]"], capture_output=True).stdout), s)
close(pid, fd); check("al salir no queda nadie esperando", settle(lambda: not subprocess.run(["pgrep", "-f", "while \\[ ! -e o[n]"], capture_output=True).stdout))
conf = first

# Una sesión guardada por una versión anterior, con bytes que no son UTF-8.
folder = os.path.join(home, ".pro-agent/sessions", os.path.realpath(work).replace("/", "_"))
bad = b"hola \xff\xb1 fin"
with open(os.path.join(folder, "9999999999999.log"), "wb") as f: f.write(b"image 29\nfoto.png\nimage/png\n/no/existe\nuser %d\n%s\n" % (len(bad), bad))
pid, fd, s = start("--continue")
wait(fd, s, "sesión recuperada")
check("y enseña lo que llevaba adjunto", "▣ foto.png" in s.text(), s)
send(fd, "sanada\r")
check("recupera una sesión con bytes no válidos", wait(fd, s, "eco: sanada"), s)
close(pid, fd)

server.kill(); shutil.rmtree(work); shutil.rmtree(home)
print("todo bien" if not failures else "%d fallo(s)" % failures)
sys.exit(1 if failures else 0)
