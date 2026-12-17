"""Servidor falso de /chat/completions en streaming (SSE), con tool_calls troceadas."""
import json, sys, time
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

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if LOG:
            with open(LOG, "a") as log: log.write(json.dumps(request) + "\n")
        if self.headers.get("Authorization") != "Bearer test-key":
            self.send_response(401); self.end_headers()
            self.wfile.write(b'{"error":{"message":"bad key"}}'); return
        messages = request["messages"]
        # Como DeepSeek: con herramientas, cada turno propio vuelve con su razonamiento.
        if "tools" in request and any(m["role"] == "assistant" and not m.get("reasoning_content") and m.get("tool_calls")
                                      for m in messages):
            self.send_response(400); self.end_headers()
            self.wfile.write(b'{"error":{"message":"falta reasoning_content"}}'); return
        users = [m["content"] for m in messages if m["role"] == "user"]
        last_user = users[-1]
        last = messages[-1]
        if "Resume esta" in last_user: events = text("RESUMEN: se crearon ficheros.")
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
        else: events = text("eco: " + last_user)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.end_headers()
        for event in [chunk({"reasoning_content": "pienso "}), chunk({"reasoning_content": "un rato"})] + events + [chunk(usage={"prompt_tokens": 11, "completion_tokens": 5})]:
            self.wfile.write(("data: " + json.dumps(event, ensure_ascii=False) + "\n\n").encode())
            self.wfile.flush()
            time.sleep(0.002)
        self.wfile.write(b"data: [DONE]\n\n")

server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
with open(sys.argv[1], "w") as f: f.write(str(server.server_address[1]))
server.serve_forever()
