"""La API de extremo a extremo, con pro-agent-server y --serve, contra un modelo falso."""
import http.client, json, os, shutil, signal, socket, subprocess, sys, tempfile, threading, time

here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
home, work = (os.path.realpath(tempfile.mkdtemp()) for _ in range(2)); shop, blog = work + "/tienda", work + "/blog"; os.mkdir(shop); os.mkdir(blog)
failures = 0

def check(name, ok, detail=""):
    global failures
    print(("ok   " if ok else "FALLO ") + name)
    if not ok: failures += 1; print("  ", detail)

model_port, log = home + "/port", home + "/requests.log"
model = subprocess.Popen([sys.executable, "-I", here + "/tests/fake_stream_server.py", model_port, log], stderr=subprocess.DEVNULL)
for _ in range(50):
    if os.path.exists(model_port) and os.path.getsize(model_port): break
    time.sleep(0.1)
names = ["llm_openai", "tool_read", "tool_write", "tool_edit", "tool_bash", "commands", "conversation", "prompt", "ask", "permissions", "history", "projects"]
def write(path, names): open(path, "w").write("".join("plugin %s/build/lib%s.so\n" % (here, p) for p in names) + "option llm_model fake\noption llm_base_url http://127.0.0.1:%s\noption tool_root .\n" % open(model_port).read())
conf, bare = home + "/test.conf", home + "/sin.conf"; write(conf, names + ["api"]); write(bare, names)
env = {k: v for k, v in os.environ.items() if not k.startswith(("OPENAI_", "PRO_AGENT"))}; env.update(HOME=home, DEEPSEEK_API_KEY="test-key")

def launch(*command, cwd=work):
    global PORT
    with socket.socket() as s: s.bind(("127.0.0.1", 0)); PORT = s.getsockname()[1]
    p = subprocess.Popen([*command, "--port", str(PORT)], cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=open(home + "/out", "w"), stderr=subprocess.STDOUT)
    for _ in range(100):
        try: socket.create_connection(("127.0.0.1", PORT), 0.2).close(); break
        except OSError: time.sleep(0.1)
    return p
def ask(method, path, body=None, key=None, timeout=60):
    c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=timeout); c.request(method, path, json.dumps(body) if isinstance(body, dict) else body.encode() if body else None, {"Authorization": "Bearer " + (key or KEY)})
    r = c.getresponse(); text = r.read().decode(); c.close()
    try: return r.status, json.loads(text)
    except ValueError: return r.status, text
def settle(test, seconds=10):
    end = time.time() + seconds
    while time.time() < end:
        if test(): return True
        time.sleep(0.1)
    return False

KEY = subprocess.run([here + "/build/pro-agent-server", "--key"], env=env, capture_output=True, text=True).stdout.strip()
server = launch(here + "/build/pro-agent-server", "--config", conf, "--projects", work + "/nuevos", shop, blog)

# --- Proyectos ---
check("pide la clave", ask("GET", "/api/projects", key="mala-mala-mala-mala")[0] == 403)
status, got = ask("GET", "/api/projects"); check("los proyectos", status == 200 and [(p["name"], p["path"], p["state"]) for p in got["projects"]] == [("tienda", shop, "stopped"), ("blog", blog, "stopped")], got)
status, got = ask("POST", "/api/projects", {"source": "otro"}); check("añade uno", status == 201 and os.path.isdir(work + "/nuevos/otro") and got["projects"][-1]["name"] == "otro", got)
status, got = ask("POST", "/api/projects", {"source": "a b"}); check("lo que no se entiende, lo dice", status == 400 and "no se entiende" in got["error"], got)
status, got = ask("DELETE", "/api/projects/otro"); check("y lo quita sin borrar nada", status == 200 and len(got["projects"]) == 2 and os.path.isdir(work + "/nuevos/otro"), got)
check("lo que no existe", ask("GET", "/api/projects/nada")[0] == 404 and ask("GET", "/api/nada")[0] == 404 and ask("PUT", "/api/projects")[0] == 405)

# --- Una tarea ---
T = "/p/tienda/api"
status, got = ask("POST", T + "/tasks?wait=30", {"text": "hola «ñandú» \"x\"\nsegunda"}); one = got.get("id") if status == 200 else None
check("arranca el proyecto, la hace y contesta", status == 200 and got["state"] == "done" and got["answer"].startswith("eco: hola «ñandú» \"x\"") and got["error"] == "" and got["project"] == shop and got["ended"].endswith("Z"), (status, got))
status, got = ask("POST", T + "/tasks", "texto tal cual"); check("sin esperar, devuelve cuál es", status == 202 and got["state"] in ("queued", "running"), (status, got)); two = got["id"]
status, got = ask("GET", T + "/tasks/%d?wait=20" % two); check("y se pregunta después", status == 200 and got["state"] == "done" and got["answer"] == "eco: texto tal cual", got)
check("lo que está mal pedido", ask("POST", T + "/tasks", {"text": " "})[0] == 400 and ask("POST", T + "/tasks", {"text": "x", "permissions": "si"})[0] == 400 and ask("GET", T + "/tasks/999")[0] == 404 and ask("GET", T + "/tasks/abc")[0] == 404 and ask("GET", T + "/nada")[0] == 404)
status, got = ask("GET", T + "/status"); check("cómo está", status == 200 and got["state"] == "idle" and got["project"] == shop and got["permission"] is None and got["task"] is None, got)

# --- Permisos ---
status, got = ask("POST", T + "/tasks?wait=30", {"text": "lento"}); check("si hace falta un permiso, deja de esperar y lo cuenta", status == 202 and got["state"] == "permission" and got["permission"]["tool"] == "bash" and "sleep 30" in got["permission"]["args"] and got["permission"]["rules"], (status, got))
three, ident = got["id"], got["permission"]["id"]
check("una respuesta a otra pregunta no vale", ask("POST", T + "/permission", {"id": ident + 1, "answer": "yes"})[0] == 409 and ask("POST", T + "/permission", {"id": ident, "answer": "quizá"})[0] == 400)
check("se contesta", ask("POST", T + "/permission", {"id": ident, "answer": "yes"})[0] == 202 and settle(lambda: ask("GET", T + "/status")[1]["state"] == "tool"), ask("GET", T + "/status"))
status, got = ask("POST", T + "/tasks", {"text": "detrás"}); four = got["id"]; check("otra espera su turno", got["state"] == "queued", got)
status, got = ask("DELETE", T + "/tasks/%d" % three); check("se cancela la que está en marcha", status == 200 and got["state"] == "cancelled", (status, got)); check("y no deja procesos", settle(lambda: not subprocess.run(["pgrep", "-fx", "sleep 30"], capture_output=True).stdout))
status, got = ask("GET", T + "/tasks/%d?wait=20" % four); check("y pasa a la siguiente, entera", got["state"] == "done" and got["answer"] == "eco: detrás", got)
check("una acabada no se cancela", ask("DELETE", T + "/tasks/%d" % four)[0] == 409)
status, got = ask("POST", T + "/tasks?wait=30", {"text": "lento", "permissions": "deny"}); check("con permissions deny no se queda esperando a nadie", status == 200 and got["state"] == "done" and got["answer"] == "fin", (status, got))

# --- Los pasos ---
c = http.client.HTTPConnection("127.0.0.1", PORT, timeout=30); ask_id = ask("POST", T + "/tasks", {"text": "lento"})[1]["id"]
c.request("GET", T + "/tasks/%d/events" % ask_id, headers={"Authorization": "Bearer " + KEY}); r = c.getresponse(); seen = []
while True:
    line = r.readline()
    if not line: break
    event = json.loads(line); seen.append(event)
    if event["type"] == "permission": ask("POST", T + "/permission", {"id": event["permission"]["id"], "answer": "no"})
c.close(); check("los pasos llegan según ocurren", [e["type"] for e in seen] == ["tool", "permission", "result", "text", "end"] and seen[0]["name"] == "bash" and seen[-1]["task"]["state"] == "done", seen)
got = ask("GET", T + "/tasks/%d/events" % ask_id)[1]; check("y se pueden volver a pedir", [json.loads(l)["type"] for l in got.splitlines()] == ["tool", "result", "text", "end"], got)

# --- Una detrás de otra, y en otra conversación ---
ids = [ask("POST", T + "/tasks", {"text": "número %d" % n})[1]["id"] for n in range(5)]
results = [ask("GET", T + "/tasks/%d?wait=30" % i)[1] for i in ids]; check("varias a la vez se hacen en orden y cada una con lo suyo", [r["answer"] for r in results] == ["eco: número %d" % n for n in range(5)], results)
def last(): return [m["content"] for m in json.loads(open(log).read().splitlines()[-1])["messages"] if m["role"] == "user"]
check("siguen la conversación", len(last()) > 5, last()); ask("POST", T + "/tasks?wait=20", {"text": "de cero", "new": True}); check("o empiezan otra", last() == ["de cero"], last())
status, got = ask("POST", T + "/tasks?wait=30", {"text": "error400"}); check("lo que falla se dice", status == 200 and (got["state"], bool(got["error"])) in (("failed", True), ("done", False)), got)
secret = "sk-abcdefghij0123456789ABCDEFG"; status, got = ask("POST", T + "/tasks?wait=20", {"text": "clave " + secret}); check("las claves no se quedan guardadas", secret in " ".join(last()) and secret not in json.dumps(got) and "CLAVE-TAPADA" in got["answer"], got)
check("solo lo lee su dueño", all(os.stat(home + "/.pro-agent/" + f).st_mode & 0o77 == 0 for f in os.listdir(home + "/.pro-agent") if f.startswith("api")))

# --- Sesiones y tareas de todos ---
check("dos proyectos a la vez", ask("POST", "/p/blog/api/tasks?wait=30", {"text": "un artículo sobre camiones"})[1]["answer"] == "eco: un artículo sobre camiones")
status, got = ask("GET", "/api/sessions"); check("las sesiones de todos", status == 200 and {s["project"] for s in got} == {shop, blog}, got)
status, got = ask("GET", "/api/sessions?q=art%C3%ADculo+camion"); check("buscar", len(got) == 1 and got[0]["project"] == blog and "«" in got[0]["match"], got)
status, full = ask("GET", "/api/sessions/%d" % got[0]["id"]); check("y verla entera", [(r["role"], r["text"]) for r in full["records"]] == [("user", "un artículo sobre camiones"), ("assistant", "eco: un artículo sobre camiones")] and full["input_tokens"] == 11, full)
check("las de uno", {s["project"] for s in ask("GET", "/api/sessions?project=blog")[1]} == {blog} and {s["project"] for s in ask("GET", T + "/sessions")[1]} == {shop} and ask("GET", "/api/sessions?project=nada")[0] == 404)
status, got = ask("GET", "/api/tasks?limit=3"); check("las tareas de todos", len(got) == 3 and got[0]["project"] == blog and ask("GET", "/api/tasks?project=tienda&state=cancelled")[1][0]["id"] == three, got)

# --- Reiniciar con tareas a medias ---
status, got = ask("POST", T + "/tasks?wait=20", {"text": "lento"}); half = got["id"]; ask("POST", T + "/permission", {"id": got["permission"]["id"], "answer": "yes"}); wait_ = ask("POST", T + "/tasks", {"text": "la que esperaba"})[1]["id"]
server.kill(); server.wait(); settle(lambda: not subprocess.run(["pgrep", "-f", "pro-agent --hu[b]"], capture_output=True).stdout)
server = launch(here + "/build/pro-agent-server", "--config", conf)
check("la que estaba a medias se da por perdida", settle(lambda: ask("GET", T + "/tasks/%d" % half)[1].get("state") == "failed") and "se cerró" in ask("GET", T + "/tasks/%d" % half)[1]["error"], ask("GET", T + "/tasks/%d" % half))
check("y la que esperaba se hace", ask("GET", T + "/tasks/%d?wait=30" % wait_)[1]["answer"] == "eco: la que esperaba", ask("GET", T + "/tasks/%d" % wait_))
ask("POST", "/api/projects/blog/stop"); check("un proyecto se para y se arranca", ask("GET", "/p/blog/api/status")[0] == 502 and ask("POST", "/api/projects/blog/start")[0] == 202 and ask("GET", "/p/blog/api/status")[0] == 200)
server.terminate(); server.wait()

# --- Sin pro-agent-server, y sin el plugin ---
server = launch(here + "/build/pro-agent", "--config", conf, "--serve", cwd=blog); check("también con --serve", ask("POST", "/api/tasks?wait=30", {"text": "suelto"})[1]["answer"] == "eco: suelto"); server.terminate(); server.wait()
server = launch(here + "/build/pro-agent", "--config", bare, "--serve", cwd=blog); check("sin el plugin no hay API", ask("GET", "/api/status")[0] == 404 and ask("GET", "/api/sessions")[0] == 200); server.terminate(); server.wait()

model.kill()
for folder in (home, work): shutil.rmtree(folder)
print("todo bien" if not failures else "%d fallo(s)" % failures); sys.exit(1 if failures else 0)
