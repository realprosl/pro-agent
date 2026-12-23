"""Servidor falso de /chat/completions en streaming (SSE), con tool_calls troceadas."""
import json, os, sys, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

LOG = sys.argv[2] if len(sys.argv) > 2 else None

def chunk(delta=None, **extra):
    body = {"choices": [{"index": 0, "delta": delta}]} if delta is not None else {"choices": []}
    body.update(extra)
    return body

def text(value):
    return [chunk({"content": value[i:i + 7]}) for i in range(0, len(value), 7)]

def call(index, ident, name, args):
    raw = json.dumps(args)
    out = [chunk({"tool_calls": [{"index": index, "id": ident, "type": "function",
                                  "function": {"name": name, "arguments": ""}}]})]
    out += [chunk({"tool_calls": [{"index": index, "function": {"arguments": raw[i:i + 5]}}]})
            for i in range(0, len(raw), 5)]
    return out

def finish(reason): return [{"choices": [{"index": 0, "delta": {}, "finish_reason": reason}]}]

def problem(messages):
    """Lo que rechazaría una API real: llamadas sin respuesta o respuestas sin llamada."""
    waiting = []
    for m in messages:
        if m["role"] == "tool":
            if m["tool_call_id"] not in waiting: return "respuesta sin su llamada"
            waiting.remove(m["tool_call_id"]); continue
        if waiting: return "llamada sin respuesta"
        waiting = [c["id"] for c in m.get("tool_calls", [])]
        for c in m.get("tool_calls", []):
            try: json.loads(c["function"]["arguments"])
            except ValueError: return "argumentos que no son JSON"
    return "llamada sin respuesta" if waiting else ""

rounds = {}
seen = {}   # cuántas veces ha llegado cada petición de las que fallan

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass

    def do_GET(self):   # la lista de modelos: /models con clave, /muchos/models sin ella
        open(LOG + ".lista", "a").write(json.dumps({"path": self.path, "key": self.headers.get("Authorization")}) + "\n")
        if self.path == "/muchos/models": status, body = 200, [{"id": "casa%d/modelo-%d-con-nombre-largo" % (i % 3, i)} for i in range(60)]
        elif self.path != "/models": status, body = 404, {}
        elif self.headers.get("Authorization") != "Bearer test-key": status, body = 401, {"error": {"message": "bad key"}}
        else: status, body = 200, {"object": "list", "data": [{"id": "fake-viejo", "created": 1}, {"id": "fake-nuevo", "created": 9, "context_length": 200000}, {"id": "text-embedding-3", "created": 10}, {"id": "malo key=X\ndefault malo"}]}
        self.send_response(status); self.end_headers(); self.wfile.write(json.dumps(body).encode())

    def do_POST(self):
        raw = self.rfile.read(int(self.headers["Content-Length"]))
        if self.path == "/v1/tools/asr":   # voz a texto: guarda lo que llega junto al registro
            with open(LOG + ".voz", "wb") as f: f.write(self.headers["Content-Type"].encode() + b"\n" + raw)
            good = self.headers.get("Authorization") == "Bearer test-key"
            busy = good and os.path.exists(LOG + ".saturado")
            self.send_response(503 if busy else 200 if good else 401); self.end_headers()
            self.wfile.write(json.dumps({"request_id": "1", "text": "Desde la «nube».", "duration_ms": 1000} if good and not busy else {"error": {"message": "no"}}).encode()); return
        if self.path == "/v1/audio/transcriptions":   # la voz, como OpenAI
            with open(LOG + ".voz", "wb") as f: f.write(raw)
            self.send_response(200); self.end_headers(); self.wfile.write(json.dumps({"text": "Por el fichero."}).encode()); return
        if self.path == "/voz/chat/completions":   # la voz dentro de un mensaje, como Gemini, que mete los errores en una lista
            with open(LOG + ".voz", "wb") as f: f.write(raw)
            bad = json.loads(raw)["model"] == "sordo"
            self.send_response(400 if bad else 200); self.end_headers()
            self.wfile.write(json.dumps([{"error": {"message": "no admite audio"}}] if bad else {"choices": [{"message": {"role": "assistant", "content": "Por el mensaje."}}]}).encode()); return
        try: request = json.loads(raw.decode("utf-8"))
        except ValueError as error:   # como las API reales: UTF-8 no válido = 400
            self.send_response(400); self.end_headers()
            self.wfile.write(json.dumps({"error": {"message": "cuerpo no válido: %s" % error}}).encode()); return
        if self.path in ("/v1/tools/search", "/v1/tools/fetch") or request.get("model") == "gpt-5-search-api":   # el buscador del proveedor
            open(LOG + ".nativo", "a").write(json.dumps({"path": self.path, "key": self.headers.get("Authorization"), "body": request}) + "\n")
            good = self.headers.get("Authorization") == "Bearer test-key"; what = request.get("query") or request.get("url") or request["messages"][0]["content"]
            status = 401 if not good else 402 if "saldo" in what else 404 if "cerrada" in what else 200
            if status != 200: found = {"error": {"message": "no", "type": "x", "param": None, "code": "x"}}
            elif "model" in request: found = {"choices": [{"message": {"role": "assistant", "content": "Según OpenAI, el 3.", "annotations": [{"type": "url_citation", "url_citation": {"title": "Oficial", "url": "https://oa.example/a"}}]}}]}
            elif self.path.endswith("fetch"): found = {"title": "Página", "content": "Leída por DeepSeek ñ" + ("\n" + "".join("línea %d ñ\n" % i for i in range(6000)) + "FINAL" if "larga" in what else "")}
            elif "vacío" in what: found = {"results": []}
            else: found = {"results": [{"title": "Uno «ñ»", "url": "https://ds.example/uno", "snippet": "corto", "summary": "resumen de uno", "content": "", "site_name": None, "date": "2026-12-01T00:00:00Z", "authority": 3}]}
            self.send_response(status); self.end_headers(); self.wfile.write(json.dumps(found).encode()); return
        if self.path == "/mcp":   # la búsqueda en internet: responde como Exa
            open(LOG + ".web", "a").write(json.dumps({"key": self.headers.get("x-api-key"), "accept": self.headers.get("Accept"), "body": request}) + "\n")
            args = request["params"]["arguments"]; what = args.get("query") or args["urls"][0]
            if "agotado" in what: self.send_response(429); self.end_headers(); self.wfile.write(b'{"jsonrpc":"2.0","error":{"code":-32000,"message":"You have hit the rate limit"},"id":1}'); return
            if "roto" in what: self.send_response(200); self.end_headers(); self.wfile.write(b"<html>"); return
            found = "Title: Notas de «Nube» 2\nURL: https://nube.example/notas#v2\nHighlights:\nSale el 3 de enero." if "query" in args else "# Notas\nVersión 2. Sigue en [esto](https://nube.example/mas)." + ("x" * 60000 if "larga" in what else "")
            self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.end_headers()
            self.wfile.write(("event: message\ndata: " + json.dumps({"result": {"content": [{"type": "text", "text": found}]}, "jsonrpc": "2.0", "id": 1}, ensure_ascii=False) + "\n\n").encode()); return
        if LOG:
            with open(LOG, "a") as log: log.write(json.dumps(request) + "\n")
        if self.headers.get("Authorization") != "Bearer test-key":
            self.send_response(401); self.end_headers()
            self.wfile.write(b'{"error":{"message":"bad key"}}'); return
        messages = request["messages"]
        if problem(messages):
            self.send_response(400); self.end_headers()
            self.wfile.write(json.dumps({"error": {"message": problem(messages)}}).encode()); return
        if request["model"] == "estrecho" and len(raw) > 30000:
            self.send_response(400); self.end_headers()
            self.wfile.write(b'{"error":{"message":"This model\'s maximum context length is 10000 tokens"}}'); return
        # Como DeepSeek: con herramientas, cada turno propio vuelve con su razonamiento.
        if "tools" in request and any(m["role"] == "assistant" and not m.get("reasoning_content") and m.get("tool_calls")
                                      for m in messages):
            self.send_response(400); self.end_headers()
            self.wfile.write(b'{"error":{"message":"falta reasoning_content"}}'); return
        parts = [p for m in messages if isinstance(m["content"], list) for p in m["content"]]
        if request["model"] == "ciego" and any(p["type"] == "image_url" for p in parts):
            self.send_response(400); self.end_headers()
            self.wfile.write(b'{"error":{"message":"This model does not support image"}}'); return
        # Solo interesa el texto que se escribe, que va al final.
        for m in messages:
            if isinstance(m["content"], list): m["content"] = m["content"][0]["text"]
            if m["role"] == "user": m["content"] = m["content"].split("</archivo>\n\n")[-1].split("imágenes]\n")[-1]
        users = [m["content"] for m in messages if m["role"] == "user"]
        last_user = users[-1]
        last = messages[-1]
        seen[last_user] = seen.get(last_user, 0) + 1
        if last_user == "caida" or (last_user == "satura" and seen[last_user] <= 2):
            self.send_response(503); self.send_header("Retry-After", "1"); self.end_headers()
            self.wfile.write(b'{"error":{"message":"servidor saturado"}}'); return
        if last_user in ("corte", "corte-p") and seen[last_user] == 1:   # se cae a media respuesta
            self.send_response(200); self.end_headers()
            for event in text("primer-intento"): self.wfile.write(("data: " + json.dumps(event) + "\n\n").encode())
            return
        if "Resume esta" in last_user:
            events = text("RESUMEN: se crearon ficheros.") if request["model"] != "mudo" else []
            if any(m["content"] == "resumen largo" for m in messages): events += finish("length")
        elif last_user == "crea":
            done = [m for m in messages if m["role"] == "tool"]
            if len(done) == 0:
                events = text("Voy a crearlo.") + call(0, "c1", "write", {"path": "sub/hola.py", "content": "def f():\n    return \"ñ\"\n"})
            elif len(done) == 1:
                events = call(0, "c2", "edit", {"path": "sub/hola.py", "oldText": "\"ñ\"", "newText": "42"}) + call(1, "c3", "read", {"path": "sub/hola.py"})
            elif len(done) == 3:
                events = call(0, "c4", "bash", {"command": "echo salida-de-bash; echo por-stderr >&2; exit 3"})
            else: events = text("Listo: creado y editado.")
        elif last_user == "lento":
            events = call(0, "s1", "bash", {"command": "sleep 30 & sleep 30; echo tarde"}) if last["role"] == "user" else text("fin")
        elif last_user == "fuera":
            events = call(0, "f1", "read", {"path": "../../etc/passwd"}) if last["role"] == "user" else text("no se pudo")
        elif last_user.startswith("guion "):   # llamadas escritas en el propio mensaje
            steps = json.loads(last_user[6:].split(" :: ")[0])
            at = len([m for m in messages[max(i for i, m in enumerate(messages) if m["role"] == "user"):] if m["role"] == "tool"])
            events = call(0, "g%d" % at, *steps[at]) if at < len(steps) else text("guion acabado")
        elif "largo-trabajo" in last_user:
            rounds[request["model"]] = rounds.get(request["model"], 0) + 1
            n = rounds[request["model"]]
            events = call(0, "r%d" % n, "read", {"path": "gordo.txt", "offset": n}) if n <= 8 else text("trabajo terminado")
        elif last_user == "minificado":
            # Sigue leyendo donde dice el resultado, como haría el modelo.
            if last["role"] == "user": events = call(0, "m1", "read", {"path": "min.js"})
            elif "sigue con offset 2]" in last["content"]: events = call(0, "m2", "read", {"path": "min.js", "offset": 2})
            elif "sigue con offset 3]" in last["content"]: events = call(0, "m3", "read", {"path": "min.js", "offset": 3})
            else: events = text("leído")
        elif last_user == "binario":
            events = call(0, "b1", "bash", {"command": "printf 'x\\377y'; yes ñ | head -c 40000"}) if last["role"] == "user" else text("bytes bien")
        elif last_user == "clave":
            events = call(0, "k1", "bash", {"command": "echo \"clave=[$DEEPSEEK_API_KEY] casa=[$HOME]\""}) if last["role"] == "user" else text("vista")
        elif last_user == "limite": events = text("a medias") + finish("length")
        elif last_user == "limite-orden":
            if last["role"] == "user":
                events = call(0, "l1", "read", {"path": "corto.txt"}) + call(1, "l2", "write", {"path": "cortado.txt", "content": "0123456789"})[:-3] + finish("length")
            else: events = text("enterado")
        elif last_user == "usa-skill":
            steps = [{"name": "saludo"}, {"name": "saludo", "file": "references/extra.md"}, {"name": "saludo", "file": "../../../fuera.txt"}]
            done = len(messages) - 1 - max(i for i, m in enumerate(messages) if m["role"] == "user")
            events = call(0, "s%d" % done, "skill", steps[done // 2]) if done // 2 < len(steps) else text("skill usada")
        elif last_user.startswith("di hola"):
            events = call(0, "h1", "hola", {}) if last["role"] == "user" else text("saludado")
        elif last_user == "markdown":
            events = text("# Título\n\nUn texto con **negrita**, `código` y 2*3*4.\n\n- uno\n- dos\n\n```py\nx = '**no**'\n```\n")
        else: events = text("eco: " + last_user) + finish("stop")
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        hours = lambda n: str(int(time.time()) + n * 3600 + 590)
        if last_user == "sub-codex":
            for k, v in {"primary-used-percent": "41.6", "primary-window-minutes": "300", "primary-reset-after-seconds": "7790",
                         "secondary-used-percent": "92", "secondary-window-minutes": "10080", "secondary-reset-at": hours(76)}.items(): self.send_header("x-codex-" + k, v)
        if last_user == "sub-claude":
            for k, v in {"5h-utilization": "0.018", "5h-reset": hours(2), "7d-utilization": "0.765", "7d-reset": hours(76)}.items(): self.send_header("anthropic-ratelimit-unified-" + k, v)
        self.end_headers()
        for event in [chunk({"reasoning_content": "pienso "}), chunk({"reasoning_content": "un rato"})] + events + [chunk(usage={"prompt_tokens": 11, "completion_tokens": 2}), chunk(usage={"prompt_tokens": 11 if request["model"] not in ("lleno", "mudo") else len(raw) // 3, "completion_tokens": 5})]:
            self.wfile.write(("data: " + json.dumps(event, ensure_ascii=False) + "\n\n").encode())
            self.wfile.flush()
            time.sleep(0.002)
        self.wfile.write(b"data: [DONE]\n\n")

server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
with open(sys.argv[1], "w") as f: f.write(str(server.server_address[1]))
server.serve_forever()
