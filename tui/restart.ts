// Vuelve a empezar en el mismo proceso, con la misma sesión: para pasar de la pantalla a la línea de
// órdenes, o al revés, al quitar o poner los plugins que la enseñan.
import { argument, argumentCount } from "estatic:process";
import { leaveScreen } from "easy-ui/lib/tui/screen";

// Lo que devuelve se copia tal cual al C++.
@cppgen function native(text: string): string { return text }

// `words`, una por línea; la primera es el nombre con el que se ve.
export function become(program: string, words: string): void {
  native("std::string all(words); std::string path(program); std::vector<std::string> parts; std::size_t from = 0; for (;;) { const auto at = all.find('\\n', from); parts.push_back(all.substr(from, at == std::string::npos ? at : at - from)); if (at == std::string::npos) break; from = at + 1; } std::vector<char*> argv; for (auto& part : parts) argv.push_back(part.data()); argv.push_back(nullptr); ::execv(path.c_str(), argv.data());");
}

/** No vuelve, salvo que falle. `resume` sigue la sesión; `models`, los elegidos. */
export function restart(program: string, resume: boolean, models: string[]): void {
  const words: string[] = [];
  let skip: boolean = false;
  for (let i = 0; i < argumentCount(); i++) {
    if (skip) { skip = false; continue; }
    if (argument(i) == "--model") { skip = true; continue; }
    if (argument(i) != "--continue" && argument(i) != "-c") words.push(argument(i));
  }
  if (resume) words.push("--continue");
  leaveScreen();
  become(program, [...words, ...models.map((name: string): string => "--model\n" + name)].join("\n"));
}
