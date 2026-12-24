#!/usr/bin/env python3
"""Rehace las imágenes del README (docs/img) con el pro-agent de build/, tecleando en él de verdad.

Lo que responde el modelo es un guion (modelo.py); lo demás es el programa tal cual, dentro de tmux.
Necesita tmux, ffmpeg y playwright con chromium. Uso: docs/capturas/generar.py [nombre...]
"""
import html, os, re, shutil, subprocess, sys, tempfile, time, unicodedata
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import modelo

here = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
out = os.path.join(here, "docs/img"); os.makedirs(out, exist_ok=True)
port = modelo.serve()
base = tempfile.mkdtemp(prefix="capturas-")
socket = os.path.join(base, "tmux")
FAILS = "Las pruebas del carrito fallan. ¿Lo arreglas?"

# --- El proyecto de ejemplo ---

FILES = {
    "carrito.py": 'class Carrito:\n    def __init__(self):\n        self.lineas = []\n\n    def anadir(self, nombre, precio, cantidad=1):\n        self.lineas.append((nombre, precio, cantidad))\n\n    def total(self, descuento=0):\n        total = sum(precio * cantidad for _, precio, cantidad in self.lineas)\n        ' + modelo.VIEJO + '\n',
    "test_carrito.py": 'import unittest\nfrom carrito import Carrito\n\nclass Pruebas(unittest.TestCase):\n    def setUp(self):\n        self.carrito = Carrito()\n        self.carrito.anadir("libro", 20, 2)\n\n    def test_total(self):\n        self.assertEqual(self.carrito.total(), 40)\n\n    def test_descuento(self):\n        self.assertEqual(self.carrito.total(descuento=10), 36)\n',
}
GIT = {"GIT_AUTHOR_NAME": "a", "GIT_AUTHOR_EMAIL": "a@example.com", "GIT_COMMITTER_NAME": "a", "GIT_COMMITTER_EMAIL": "a@example.com"}

def prepare(name, extra):
    home = os.path.join(base, name); work = os.path.join(home, "tienda"); os.makedirs(work); os.makedirs(home + "/bin")
    for file, text in FILES.items():
        with open(os.path.join(work, file), "w") as f: f.write(text)
    with open(work + "/.gitignore", "w") as f: f.write("__pycache__/\n")
    for order in (["init", "-q", "-b", "main"], ["add", "-A"], ["commit", "-q", "-m", "Carrito"]): subprocess.run(["git", *order], cwd=work, env={**os.environ, **GIT}, check=True)
    shipped = open(os.path.join(here, "tui.conf")).read().replace("plugin build/", "plugin %s/build/" % here)
    # Sin bubblewrap avisaría en cada orden.
    if not shutil.which("bwrap"): shipped = "\n".join(row for row in shipped.split("\n") if "libsandbox" not in row)
    # De una opción repetida vale la primera.
    with open(home + "/tui.conf", "w") as f:
        f.write("option llm_model demo\noption llm_base_url http://127.0.0.1:%d\noption llm_context 200000\noption permission_mode ask\nallow bash(python3 -m unittest:*)\n%s\n%s" % (port, extra, shipped))
    return home, work

# --- El terminal ---

class Terminal:
    def __init__(self, name, width=100, height=30, extra="", args="", setup=None):
        self.name = name; self.width = width; self.height = height
        self.home, self.work = prepare(name, extra)
        if setup: setup(self)
        env = {"HOME": self.home, "PATH": self.home + "/bin:" + os.environ["PATH"], "DEEPSEEK_API_KEY": "ejemplo", "COLORTERM": "truecolor", "LANG": "C.UTF-8", "PYTHONDONTWRITEBYTECODE": "1"}
        clean = ["env", "-i", "TERM=tmux-256color", *["%s=%s" % pair for pair in env.items()]]
        self.tmux("new-session", "-d", "-s", name, "-x", str(width), "-y", str(height), "-c", self.work, *clean, os.path.join(here, "build/pro-agent"), "--config", self.home + "/tui.conf", *args.split())
        self.tmux("set", "-g", "status", "off")
    def tmux(self, *args): return subprocess.run(["tmux", "-S", socket, "-f", "/dev/null", *args], capture_output=True, text=True, check=True).stdout
    def screen(self): return self.tmux("capture-pane", "-e", "-p", "-N", "-t", self.name)
    def text(self): return self.tmux("capture-pane", "-p", "-t", self.name)
    def key(self, *keys): self.tmux("send-keys", "-t", self.name, *keys); time.sleep(0.2)
    def write(self, text): self.tmux("send-keys", "-t", self.name, "-l", text); time.sleep(0.2)
    def wait(self, wanted, seconds=30):
        end = time.time() + seconds
        while time.time() < end:
            if wanted in self.text(): time.sleep(0.4); return
            time.sleep(0.05)
        raise SystemExit("%s: no sale «%s»\n%s" % (self.name, wanted, self.text()))
    def clear(self): self.write("/clear"); self.key("Escape"); self.key("Enter"); time.sleep(0.4)
    def close(self): subprocess.run(["tmux", "-S", socket, "kill-session", "-t", self.name], capture_output=True)

# --- De la pantalla a la imagen ---

BASIC = ["#3b4048", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#c8ccd4", "#6b7280", "#ef8b93", "#b2d68f", "#f0d399", "#83c3f7", "#d79ae6", "#7ccbd5", "#ffffff"]
FG, BG = "#d7dae0", "#14161b"

def indexed(n):
    if n < 16: return BASIC[n]
    if n >= 232: return "#" + "%02x" % (8 + (n - 232) * 10) * 3
    n -= 16; level = [0, 95, 135, 175, 215, 255]
    return "#%02x%02x%02x" % (level[n // 36], level[n // 6 % 6], level[n % 6])

def to_html(screen, height):
    rows, style = [], {}
    for line in screen.split("\n")[:height]:
        cells = []
        for m in re.finditer(r"\x1b\[([\d;:]*)m|\x1b[()][A-Z0-9]|([\x0e\x0f])|([^\x1b])", line):
            if m.group(1) is not None:
                codes = [int(c or 0) for c in re.split("[;:]", m.group(1))]
                while codes:
                    c = codes.pop(0)
                    if c == 0: style = {}
                    elif c in (1, 2, 3, 4, 7): style = {**style, c: True}
                    elif c in (22, 23, 24, 27): style = {k: v for k, v in style.items() if k not in {22: (1, 2), 23: (3,), 24: (4,), 27: (7,)}[c]}
                    elif c in (38, 48):
                        mode = codes.pop(0)
                        style = {**style, c: indexed(codes.pop(0)) if mode == 5 else "#%02x%02x%02x" % (codes.pop(0), codes.pop(0), codes.pop(0))}
                    elif c in (39, 49): style = {k: v for k, v in style.items() if k != c - 1}
                    elif 30 <= c <= 37 or 90 <= c <= 97: style = {**style, 38: BASIC[c - 30 if c < 90 else c - 82]}
                    elif 40 <= c <= 47 or 100 <= c <= 107: style = {**style, 48: BASIC[c - 40 if c < 100 else c - 92]}
            elif m.group(3): cells.append((m.group(3), style))
        row = ""
        for char, s in cells:
            fg, bg = s.get(38, FG), s.get(48, "")
            if s.get(7): fg, bg = bg or BG, fg
            css = "color:%s;" % fg + ("background:%s;" % bg if bg else "") + ("font-weight:bold;" if s.get(1) else "") + ("opacity:.6;" if s.get(2) else "") + ("font-style:italic;" if s.get(3) else "") + ("text-decoration:underline;" if s.get(4) else "")
            wide = " class=w" if unicodedata.east_asian_width(char) in "WF" else ""
            row += "<i%s style='%s'>%s</i>" % (wide, css, html.escape(char)) if char != " " or bg or s.get(4) else "<i> </i>"
        rows.append("<p>%s</p>" % row)
    return "".join(rows)

PAGE = """<meta charset=utf-8><style>*{margin:0;box-sizing:border-box}body{background:transparent;display:inline-block;padding:2px}
#v{background:%s;border:1px solid #333842;border-radius:10px;overflow:hidden;display:inline-block}
#b{height:30px;background:#20232a;display:flex;align-items:center;gap:8px;padding:0 13px}#b b{width:11px;height:11px;border-radius:50%%}
#t{padding:12px 14px;font:15px/17px "DejaVu Sans Mono",monospace}p{height:17px;white-space:pre;display:flex}
i{font-style:normal;display:block;width:9.03px;height:17px;white-space:pre}i.w{width:18.06px}</style>
<div id=v><div id=b><b style="background:#e0645c"></b><b style="background:#dfb04a"></b><b style="background:#5fb35a"></b></div><div id=t></div></div>""" % BG

class Painter:
    def __init__(self, browser, scale=2, plain=False):
        self.page = browser.new_page(viewport={"width": 1400, "height": 1000}, device_scale_factor=scale); self.page.set_content(PAGE)
        if plain: self.page.add_style_tag(content="#v{border-radius:0;border:0}")
    def paint(self, screen, height, path):
        self.page.evaluate("h => document.getElementById('t').innerHTML = h", to_html(screen, height))
        self.page.locator("#v").screenshot(path=path, omit_background=True)

def small(path): subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", path, "-vf", "split[a][b];[a]palettegen=max_colors=255:reserve_transparent=1[p];[b][p]paletteuse=dither=none", path + ".png"], check=True); os.replace(path + ".png", path)

browser = None
def shot(t, name):
    """Sin las filas vacías de arriba."""
    path = "%s/%s.png" % (out, name); plain = t.text().split("\n"); first = next(i for i, row in enumerate(plain) if row.strip())
    Painter(browser).paint("\n".join(t.screen().split("\n")[first:]), t.height - first, path); small(path); print(name)

# --- Las escenas ---

def demo():
    """La animación de la portada."""
    t = Terminal("demo", 113, 30); t.wait("herramientas:"); frames = []; begun = time.time()
    def film(until=None, seconds=30.0):
        end = time.time() + seconds
        while time.time() < end:
            screen = t.screen()
            if not frames or frames[-1][1] != screen: frames.append((time.time() - begun, screen))
            if until and until in t.text(): return
            time.sleep(0.05)
        if until: raise SystemExit("demo: no sale «%s»\n%s" % (until, t.text()))
    film(seconds=0.8)
    for char in FAILS: t.tmux("send-keys", "-t", t.name, "-l", char); film(seconds=0.05)
    film(seconds=0.5); t.key("Enter"); film("¿Permitir edit?"); film(seconds=2.0); t.write("y"); film("Solo ha cambiado"); film(seconds=1.0)
    end = time.time() - begun + 3.5; t.close()
    folder = os.path.join(base, "cuadros"); os.makedirs(folder); painter = Painter(browser, 1, True); listed = ""
    for i, (at, screen) in enumerate(frames):
        painter.paint(screen, t.height, "%s/%04d.png" % (folder, i))
        listed += "file '%04d.png'\nduration %.3f\n" % (i, (frames[i + 1][0] if i + 1 < len(frames) else end) - at)
    with open(folder + "/lista", "w") as f: f.write(listed + "file '%04d.png'\n" % (len(frames) - 1))
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "concat", "-i", folder + "/lista", "-vf", "fps=12,split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle", out + "/demo.gif"], check=True)
    print("demo", len(frames), "cuadros")

def permiso():
    t = Terminal("permiso", 113, 30); t.wait("herramientas:"); t.write(FAILS); t.key("Enter"); t.wait("¿Permitir edit?"); shot(t, "permiso"); t.close()

def agentes():
    t = Terminal("agentes", 116, 26, "option panel_git off"); t.wait("herramientas:"); t.clear(); t.write("Investiga cómo se calculan los precios y qué falta por probar"); t.key("Enter")
    t.wait("Miro también cómo"); shot(t, "agentes"); t.close()

def modelos():
    t = Terminal("modelos", 96, 24, "option panel_git off"); t.wait("ctrl+o")
    for one in ("claude  model=anthropic/claude-sonnet url=https://openrouter.ai/api/v1 key=OPENROUTER_API_KEY", "gemini  model=gemini-flash-latest url=https://generativelanguage.googleapis.com/v1beta/openai key=GEMINI_API_KEY", "local  model=qwen3 url=http://localhost:11434/v1"):
        t.write("/models add " + one); t.key("Enter"); time.sleep(0.6)
    t.clear(); t.write("/model"); t.key("Escape"); t.key("Enter"); time.sleep(1.2); shot(t, "modelos"); t.close()

def voz():
    def key(t):
        os.makedirs(t.home + "/.pro-agent")
        with open(t.home + "/.pro-agent/keys", "w") as f: f.write("GEMINI_API_KEY=ejemplo\n")
    t = Terminal("voz", 96, 24, "option panel_git off\noption voice_button off", setup=key); t.wait("ctrl+o"); t.clear()
    t.write("/voice use "); t.wait("en tu equipo"); shot(t, "voz"); t.close()

def gestor():
    t = Terminal("gestor", 96, 30); t.wait("herramientas:"); t.key("C-p"); time.sleep(1.0); shot(t, "plugins"); t.close()

def web():
    t = Terminal("web", 170, 40, "option panel_git right"); t.wait("herramientas:"); t.write("/web"); t.key("Enter"); t.wait("http://127")
    url = re.search(r"http://127\S+", t.text().replace("\n", " ")).group(0)
    page = browser.new_page(viewport={"width": 1180, "height": 760}, device_scale_factor=1.5, color_scheme="dark"); page.goto(url); page.wait_for_timeout(1500)
    t.clear(); t.write(FAILS); t.key("Enter"); t.wait("¿Permitir edit?"); page.wait_for_timeout(1500)
    page.screenshot(path=out + "/web.png"); small(out + "/web.png"); print("web"); t.close()

scenes = [demo, permiso, agentes, modelos, voz, gestor, web]
try:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for scene in scenes:
            if len(sys.argv) < 2 or scene.__name__ in sys.argv[1:]: scene()
finally:
    subprocess.run(["tmux", "-S", socket, "kill-server"], capture_output=True)
    shutil.rmtree(base, ignore_errors=True)
