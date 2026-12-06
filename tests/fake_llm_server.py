#!/usr/bin/env python3
"""Servidor falso de /chat/completions para probar llm_deepseek sin red ni clave.

Escribe su puerto en el fichero dado como argumento y atiende hasta recibir SIGTERM.
- Exige la cabecera Authorization: Bearer test-key (si no, 401).
- Si el último mensaje es un resultado de herramienta, responde en texto (con escapes \\u y un par sustituto).
- Si el usuario pregunta por la hora, responde "CALL time".
- Si pide un fallo ("falla"), responde 500 con un cuerpo de error.
"""
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        if self.headers.get("Authorization") != "Bearer test-key":
            return self.reply(401, {"error": {"message": "bad key"}})
        messages = body["messages"]
        assert body["model"] == "fake-model" and messages[0]["role"] == "system"
        assert "CALL <herramienta>" in messages[0]["content"], "falta el protocolo de herramientas"
        last = messages[-1]["content"]
        if "falla" in last: return self.reply(500, {"error": {"message": "boom"}})
        if last.startswith("Resultado de la herramienta:"):
            # ensure_ascii=True en json.dumps emite á y el par sustituto del emoji
            text = "Son las " + last.split("\n", 1)[1].strip().split(" ")[-1] + " — ¡listo! 😀 línea1\nlínea2 \"citada\""
        elif "hora" in last: text = "CALL time"
        else: text = "hola desde el servidor falso"
        self.reply(200, {"choices": [{"message": {"role": "assistant", "content": text}}]})
    def reply(self, status, payload):
        data = json.dumps(payload).encode()
        self.send_response(status); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)

server = HTTPServer(("127.0.0.1", 0), Handler)
open(sys.argv[1], "w").write(str(server.server_port))
server.serve_forever()
