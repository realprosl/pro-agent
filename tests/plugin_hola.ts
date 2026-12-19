// Plugin mínimo para probar la carga en caliente: solo lógica, sin vista.
// test.sh lo compila dos veces, cambiando el número de versión.
@dlexport("plugin_info") function info(): string { return "hola\ntool:hola,prompt:hola\ntool:hola: saluda"; }
@dlexport("plugin_schema") function schema(): string { return "{\"name\":\"hola\",\"description\":\"Saluda\",\"parameters\":{\"type\":\"object\",\"properties\":{}}}"; }
@dlexport("plugin_call") function call(service: string, payload: string): Result<string> {
  if (service == "prompt:hola") return ok("Trozo de hola, versión 1.");
  return ok("done\nhola, versión 1");
}
