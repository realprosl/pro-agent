// Modo -p: una petición, la respuesta por la salida y fin. Sin pantalla ni preguntas.
import { exitProcess } from "estatic:process";
import process from "estatic:process";
import { jsonEscape } from "estatic:json";
import { phase, submit, setUnattended } from "./agent";
import { takeAttachments } from "./attachments";
import { entries, sessionPath } from "./state";
import { shareGroup } from "./proc";
import { Spent, spent } from "./usage";

// La última respuesta y, si no acabó bien, por qué.
function finish(asJson: boolean): void {
  let answer: string = "";
  let failure: string = "";
  for (const entry of entries.peek()) {
    const text: string = entry.text.peek();
    if (entry.kind == "assistant") { answer = text; failure = ""; }
    else if (entry.kind == "error") failure = text;
    else if (entry.kind == "info" && (text.startsWith("límite de ") || text.startsWith("respuesta cortada"))) failure = text;
    else if (entry.kind == "tool") answer = "";
  }
  if (failure.length == 0 && answer.trim().length == 0) failure = "el modelo no respondió nada";
  if (asJson) {
    const s: Spent = spent.peek();
    print(`{"result":"${jsonEscape(answer)}","error":"${jsonEscape(failure)}","input_tokens":${s.input},"output_tokens":${s.output},"session":"${jsonEscape(sessionPath())}"}`);
  } else {
    if (answer.length > 0) print(answer);
    if (failure.length > 0) printError("pro-agent: " + failure);
  }
  exitProcess(failure.length > 0 ? 1 : 0);
}

let input: string = "";

// `prompt` "-" la lee de la entrada.
export function runHeadless(prompt: string, asJson: boolean): void {
  if (prompt != "-") { begin(prompt, asJson); return; }
  process.stdin.on("data", (chunk: string) => { input = input + chunk; });
  process.stdin.on("end", () => { begin(input.trim(), asJson); });
}

function begin(text: string, asJson: boolean): void {
  if (text.length == 0) { printError("pro-agent: falta la petición"); exitProcess(2); }
  setUnattended();
  shareGroup();
  submit(text, takeAttachments(text));
  setInterval(() => { if (phase.peek() == "idle") finish(asJson); }, 20);
}
