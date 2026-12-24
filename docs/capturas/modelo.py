"""El modelo de las capturas: responde a cada petición con un guion, en /chat/completions con SSE."""
import json, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

VIEJO = "return total - descuento"
NUEVO = "return total * (100 - descuento) / 100"
PRUEBAS = ("bash", {"command": "python3 -m unittest -q"})

# Por cada petición, sus pasos: lo que escribe y las herramientas que usa.
GUION = {
    "Las pruebas del carrito fallan. ¿Lo arreglas?": [
        ("Primero, qué falla.", [PRUEBAS]),
        ("", [("read", {"path": "carrito.py"})]),
        ("`descuento` es un porcentaje, pero se resta como si fueran euros.", [("edit", {"path": "carrito.py", "oldText": VIEJO, "newText": NUEVO})]),
        ("", [PRUEBAS]),
        ("Arreglado: las **2 pruebas** pasan.\n\n- `total()` restaba el descuento en euros; ahora aplica el porcentaje.\n- Solo ha cambiado una línea de `carrito.py`.", []),
    ],
    "Investiga cómo se calculan los precios y qué falta por probar": [
        ("Lo reparto en dos encargos.", [("agent", {"prompt": "Localiza dónde se calculan los precios"})]),
        ("", [("agent", {"prompt": "Busca qué funciones no tienen pruebas"})]),
        ("Los precios salen de `total()`. Falta probar `anadir()` con cantidades negativas.", []),
    ],
    "Localiza dónde se calculan los precios": [
        ("Busco los usos de precio.", [("grep", {"pattern": "precio"})]),
        ("", [("read", {"path": "carrito.py"})]),
        ("Todo pasa por `total()`, en carrito.py: suma precio × cantidad y aplica el descuento.", []),
    ],
    "Busca qué funciones no tienen pruebas": [
        ("Comparo el código con las pruebas.", [("grep", {"pattern": "def "})]),
        ("", [("read", {"path": "test_carrito.py"})]),
        ("Miro también cómo se usan en el resto del proyecto.", [("glob", {"pattern": "**/*.py"})]),
        ("`anadir()` no comprueba cantidades negativas y ninguna prueba lo cubre.", []),
    ],
}

class Modelo(BaseHTTPRequestHandler):
    def log_message(self, *args): pass

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        messages = request["messages"]
        at = max(i for i, m in enumerate(messages) if m["role"] == "user")
        asked = messages[at]["content"]
        steps = GUION.get(asked, [("Hola.", [])])
        text, calls = steps[min(sum(m["role"] == "assistant" for m in messages[at:]), len(steps) - 1)]
        self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.end_headers()
        def say(delta=None, **more):
            body = {"choices": [] if delta is None else [{"index": 0, "delta": delta}], **more}
            self.wfile.write(("data: " + json.dumps(body) + "\n\n").encode()); self.wfile.flush()
        say({"reasoning_content": "Veamos."}); time.sleep(0.5)
        for i in range(0, len(text), 4): say({"content": text[i:i + 4]}); time.sleep(0.03)
        for i, (name, args) in enumerate(calls):
            say({"tool_calls": [{"index": i, "id": "c%d-%d" % (len(messages), i), "type": "function", "function": {"name": name, "arguments": json.dumps(args)}}]})
        size = len(json.dumps(messages)) // 4 + 3200
        say(usage={"prompt_tokens": size, "completion_tokens": len(text) // 3 + 40 * len(calls) + 12})
        self.wfile.write(b"data: [DONE]\n\n")

class Servidor(ThreadingHTTPServer):
    def handle_error(self, *args): pass   # al cerrar el agente se corta la respuesta

def serve():
    server = Servidor(("127.0.0.1", 0), Modelo)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server.server_address[1]
