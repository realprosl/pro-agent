// Modo -p: una petición, la respuesta por la salida y fin. Sin pantalla ni preguntas.
// Con --progress sale también, según ocurre, todo lo que hace hasta llegar a ella.
import { exitProcess } from "estatic:process";
import process from "estatic:process";
import { jsonEscape } from "estatic:json";
import { abort, phase, submit, setUnattended } from "./agent";
import { takeAttachments } from "./attachments";
import { sessionPath } from "./state";
import { Outcome, outcomeOf } from "./outcome";
import { shareGroup } from "./proc";
import { Spent, spent } from "./usage";
import { onProgress } from "./progress";
import { Step, ProgressText, stepToJson, stepFromJson } from "./progress_format";
import terminal from "estatic:terminal";

const written: ProgressText = new ProgressText();
let nobody: boolean = false;      // quien escuchaba se ha ido

// Solo lo apunta: se llama desde dentro del bucle del agente, y no puede pararlo a medias.
function tell(text: string): void {
  if (text.length > 0 && (terminal.write(text) == false || terminal.flush() == false)) nobody = true;
}

function showStep(kind: string, text: string): void {
  if (kind == "error") return;     // al final, por la salida de errores
  if (kind != "agent") { tell(written.add(kind, text, "")); return; }
  const step: Step = stepFromJson(text);
  tell(written.add(step.kind, step.text, "    "));
}

// La última respuesta y, si no acabó bien, por qué.
function finish(asJson: boolean, progress: boolean): void {
  const done: Outcome = outcomeOf(0);
  const answer: string = done.answer;
  const failure: string = done.failure;
  if (asJson) {
    const s: Spent = spent.peek();
    const tag: string = progress ? "\"type\":\"result\"," : "";
    print(`{${tag}"result":"${jsonEscape(answer)}","error":"${jsonEscape(failure)}","input_tokens":${s.input},"output_tokens":${s.output},"session":"${jsonEscape(sessionPath())}"}`);
  } else {
    if (progress) tell(written.close());     // la respuesta ya ha salido
    else if (answer.length > 0) print(answer);
    if (failure.length > 0) printError("pro-agent: " + failure);
  }
  exitProcess(failure.length > 0 ? 1 : 0);
}

let input: string = "";

// `prompt` "-" la lee de la entrada.
export function runHeadless(prompt: string, asJson: boolean, progress: boolean): void {
  if (prompt != "-") { begin(prompt, asJson, progress); return; }
  process.stdin.on("data", (chunk: string) => { input = input + chunk; });
  process.stdin.on("end", () => { begin(input.trim(), asJson, progress); });
}

function begin(text: string, asJson: boolean, progress: boolean): void {
  if (text.length == 0) { printError("pro-agent: falta la petición"); exitProcess(2); }
  setUnattended();
  shareGroup();
  if (progress) onProgress((kind: string, value: string): void => {
    if (asJson) tell(stepToJson(kind, value) + "\n"); else showStep(kind, value);
  });
  submit(text, takeAttachments(text));
  setInterval(() => {
    if (nobody) { abort(); exitProcess(1); }     // seguir solo gastaría
    if (phase.peek() == "idle") finish(asJson, progress);
  }, 20);
}
