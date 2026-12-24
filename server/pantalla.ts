// La lista de proyectos: la misma en el navegador y en un terminal (--connect).
import { Style, View, component, go, useKey, useSignal, theme, FILL, Box, Button, Column, Empty, Heading, Muted, Row, Text, TextInput } from "easy-ui/ui";

import { Web } from "easy-ui/html";
import { Project, findProject, forgetProject, projects } from "./projects";
import { add, busy, problem } from "./add";
import { Status, startProject, statusOf, stopProject } from "./children";

function clase(name: string): Style[] { return [new Web({ className: name })]; }

function described(s: Status): string {
  if (s.state == "" || s.state == "stopped") return "parado";
  if (s.state == "failed") return "se ha cerrado";
  if (s.state == "starting") return "arrancando";
  if (s.state == "idle") return "en espera";
  return s.state == "confirm" ? "pide permiso" : "trabajando";
}
function isOn(s: Status): boolean { return s.state != "" && s.state != "stopped" && s.state != "failed"; }

function open(name: string): void {
  const project = findProject(name);
  if (project === undefined) return;
  startProject(project);
  go("/p/" + name + "/");
}

function Proyecto(project: Project): View {
  const t = theme();
  const name: string = project.name;
  const now: Status = statusOf(name);
  return Column({ width: FILL, style: clase("proyecto") },
    Row({ gap: 2, style: clase("proyecto-fila") },
      Button({ onPress: () => { open(name); } }, Text(name)),
      Text(described(now), { color: now.state == "confirm" ? t.warning : now.state == "failed" ? t.danger : isOn(now) ? t.success : t.muted }),
      isOn(now)
        ? Button({ ghost: true, onPress: () => { stopProject(name); } }, Text("parar"))
        : Button({ ghost: true, onPress: () => { forgetProject(name); } }, Text("quitar de la lista"))),
    Muted(project.path),
    now.state == "failed" ? Text(now.problem, { color: t.danger }) : Empty());
}

function Nuevo(): View {
  const typed = useSignal("");
  return Box({ width: FILL, title: "Añadir (enter)" },
    TextInput({ bind: typed, width: FILL, placeholder: "/ruta, usuario/repo o un nombre nuevo", onSubmit: (text: string) => { if (add(text)) typed.set(""); } }));
}

function Aviso(): View {
  const t = theme();
  if (busy.get().length > 0) return Muted(busy.get());
  return problem.get().length > 0 ? Text(problem.get(), { color: t.danger }) : Empty();
}

function Lista(): View {
  const all: Project[] = projects.get();
  if (all.length == 0) return Muted("Aún no hay ninguno. Escribe abajo una carpeta de este equipo, un repositorio que clonar o el nombre de uno nuevo.");
  return Column({ width: FILL, gap: 1 }, ...all.map((p: Project): View => component(p.name, () => Proyecto(p))));
}

export function Portada(): View {
  useKey("escape", () => { problem.set(""); });
  return Column({ width: FILL, gap: 1, style: clase("portada") },
    Heading("pro-agent · proyectos"),
    component("lista", Lista),
    component("nuevo", Nuevo),
    component("aviso", Aviso),
    Muted("tab mueve · enter abre · ctrl+c sale"));
}

export const estilo: string = `
.portada{max-width:46rem;margin:0 auto;padding:1.25rem;box-sizing:border-box}
.proyecto{background:var(--ui-surface);border-radius:.8rem;padding:.8rem 1rem;box-sizing:border-box}
.proyecto-fila{align-items:center;flex-wrap:wrap}
`;
