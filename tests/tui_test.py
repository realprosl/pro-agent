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
    for p in ["llm_openai", "tool_read", "tool_write", "tool_edit", "tool_bash", "skills", "attach"]:
        f.write("plugin %s/build/lib%s.so\n" % (here, p))
    f.write("option llm_model fake\noption llm_base_url http://127.0.0.1:%s\noption tool_root .\n" % open(server_port).read())

def start(*args, key="test-key", env=None):
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(work)
        for name in ["OPENAI_BASE_URL", "OPENAI_API_KEY", "OPENAI_MODEL"]: os.environ.pop(name, None)
        os.environ.update(HOME=home, DEEPSEEK_API_KEY=key, TERM="xterm")
        os.environ.update(env or {})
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
        if needle in screen.text():
            # El repintado puede llegar en varios trozos: se lee hasta que pare.
            while time.time() < end and select.select([fd], [], [], 0.03)[0]:
                try: screen.feed(os.read(fd, 65536))
                except OSError: break
            return True
    return needle in screen.text()

def send(fd, s): os.write(fd, s.encode()); time.sleep(0.15)

pid, fd, s = start()
check("arranca", wait(fd, s, "herramientas: read, write, edit, bash"), s)
check("icono de prompt", wait(fd, s, "› │"), s)
send(fd, "/he")
check("icono de comando", wait(fd, s, "/ │ /he"), s)
send(fd, "\x7f\x7f\x7f")
wait(fd, s, "› │")
send(fd, "hola ñandú\r")
check("respuesta en streaming y UTF-8", wait(fd, s, "eco: hola ñandú"), s)
check("cuenta tokens", wait(fd, s, "↑11 ↓5 · ctx 11"), s)
check("modelo y carpeta en el borde del recuadro", re.search(r"╭─ fake ─+ " + re.escape(os.path.realpath(work)) + " ─╮", s.text()), s)
check("sin datos no hay suscripción", "▰" not in s.text(), s)
send(fd, "crea\r")
check("pide permiso para write", wait(fd, s, "¿Permitir write?"), s)
check("icono de fichero", "✎ ¿Permitir" in s.text(), s)
check("no escribe antes del sí", not os.path.exists(os.path.join(work, "sub/hola.py")))
check("write se ve como líneas añadidas", "+ def f():" in s.text() and '{"path"' not in s.text(), s)
send(fd, "y")
check("pide permiso para edit", wait(fd, s, "¿Permitir edit?"), s)
check("edit se ve como un diff", '- "ñ"' in s.text() and "+ 42" in s.text(), s)
send(fd, "a")
check("pide permiso para bash", wait(fd, s, "¿Permitir bash?"), s)
check("icono de terminal", "$ ¿Permitir" in s.text(), s)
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
    sent = requests(user)
    return ["", ""] + [m["content"] for m in (sent[-1] if sent else []) if m["role"] == "tool"]
def valid(text):
    try: json.loads(text); return True
    except ValueError: return False
def close(pid, fd):
    """Sale con ctrl+c; si no responde, lo mata para que la prueba no se quede colgada."""
    send(fd, "\x03")
    for _ in range(50):
        if os.waitpid(pid, os.WNOHANG)[0]: return
        time.sleep(0.1)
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
check("un error no borra lo que estaba en cola", wait(fd, s, "│ no me pierdas"), s)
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
check("pegar varias líneas no envía nada", wait(fd, s, "│ segunda línea") and "eco: dictado" not in s.text(), s)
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
check("soltar un archivo lo escribe como @ruta", wait(fd, s, "│ @notas.md"), s); send(fd, "\x15")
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
check("o el texto, si no hay imagen", wait(fd, s, "│ texto dictado"), s); send(fd, "\x15")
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
check("no se queda sin modelo", wait(fd, s, "se quedaría sin modelo"), s)
send(fd, "/plugin load %s\r" % conf)
check("un fichero que no es un plugin no rompe nada", wait(fd, s, "dlopen"), s)
close(pid, fd)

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
