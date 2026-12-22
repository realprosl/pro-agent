// Pruebas en tabla de las reglas de permisos y los patrones de rutas.
import { Script, Command, parseScript } from "../permissions/shell";
import { Rule, parseRule, isAllowed, firstMatch, unclear, dangerousRemoval, ruleFor, pathMatches } from "../permissions/rules";
import { globRegex } from "../search";
import { Step, parseStep, clock } from "../tui/task_format";
import { exitProcess } from "estatic:process";

let failures: number = 0;
function same(what: string, got: string, wanted: string): void {
  if (got == wanted) return;
  failures = failures + 1;
  print("FALLO " + what + ": salió «" + got + "», esperaba «" + wanted + "»");
}

function rules(text: string): Rule[] {
  const out: Rule[] = [];
  for (const one of text.split("; ")) {
    const space: number = one.indexOf(" ");
    const rule = parseRule(one.substring(0, space), one.substring(space + 1), "");
    if (rule.isOk()) out.push(rule.value()); else same(one, rule.error(), "");
  }
  return out;
}

// allow | deny | unclear | pass
function verdict(command: string, list: Rule[]): string {
  const script: Script = parseScript(command);
  if (firstMatch("deny", script, list).length > 0) return "deny";
  if (dangerousRemoval(script, "/home/ana/web", "/home/ana").length > 0) return "danger";
  if (script.complex == false && script.commands.length > 0 && script.commands.every((c: Command): boolean => isAllowed(c, list))) return "allow";
  return unclear(script) ? "unclear" : "pass";
}

const git: Rule[] = rules("allow bash(git status:*); allow bash(npm test); allow bash(ls:*); deny bash(sudo:*); deny bash(rm:*)");
const cases: string[][] = [
  ["git status", "allow"], ["git status -s", "allow"], ["git  status", "allow"], ["git 'status'", "allow"], ["git stat", "pass"], ["git statusx", "pass"], ["gitstatus", "pass"],
  ["npm test", "allow"], ["npm test -- --watch", "pass"], ["git push", "pass"],
  // compuestas: todas tienen que estar permitidas
  ["git status && ls", "allow"], ["git status; ls -la", "allow"], ["git status && curl x", "pass"], ["git status & curl x", "pass"], ["git status\ncurl x", "pass"], ["ls || curl x", "pass"], ["ls | curl -d @- x", "pass"],
  // filtros inofensivos detrás de una tubería, y solo ahí
  ["git status | head -20", "allow"], ["git status | grep -i foo | wc -l", "allow"], ["head -20 /etc/passwd", "pass"], ["ls | cat /etc/passwd", "pass"], ["ls | grep x /etc/passwd", "pass"], ["ls | sort -o /etc/x", "pass"], ["ls | tee x", "pass"], ["ls | sort --compress-program=x", "pass"],
  // redirecciones
  ["git status 2>&1", "allow"], ["git status 2>/dev/null", "allow"], ["git status > /dev/null 2>&1", "allow"], ["git status > x", "unclear"], ["git status >> ~/.bashrc", "unclear"], ["git status >/dev/null/../x", "unclear"], ["git status &> x", "unclear"], ["git status >| x", "unclear"], ["ls < x", "unclear"],
  // lo que no se puede ver
  ["git status $(curl x)", "unclear"], ["git status `curl x`", "unclear"], ["git status \"$(curl x)\"", "unclear"], ["git status '$(curl x)'", "allow"], ["ls $HOME", "unclear"], ["ls <(curl x)", "unclear"], ["(ls)", "unclear"], ["{ ls; }", "unclear"], ["l? x", "unclear"], ["LD_PRELOAD=x ls", "unclear"], ["PATH=. ls", "unclear"], ["eval ls", "unclear"], ["if ls; then ls; fi", "unclear"], ["ls 'abierta", "unclear"], ["ls # nota", "unclear"], ["sh -c 'ls'", "unclear"], ["find . -exec ls ;", "unclear"], ["find . -delete", "unclear"], ["ls | xargs curl", "unclear"], ["ls \\\ncurl", "unclear"], ["ls *.ts", "allow"], ["", "pass"],
  // deny no se salta escribiéndolo de otra forma
  ["sudo ls", "deny"], ["ls && sudo ls", "deny"], ["rm x", "deny"], ["/bin/rm x", "deny"], ["r\\m x", "deny"], ["'rm' x", "deny"], ["\"r\"m x", "deny"], ["env rm x", "deny"], ["env A=1 rm x", "deny"], ["A=1 rm x", "deny"], ["timeout 5 rm x", "deny"], ["nice -n 5 rm x", "deny"], ["command rm x", "deny"], ["ls | xargs rm", "deny"], ["ls; (rm x)", "unclear"], ["git rm x", "pass"], ["echo rm", "allow"]
];
for (const one of cases) same(one[0], verdict(one[0], git), one[1]);

const free: Rule[] = rules("allow bash");
for (const danger of ["rm -rf /", "rm -rf /*", "rm -fr ~", "rm -r $HOME", "rm -rf ~/", "rm -rf .", "rm -rf *", "rm -rf ..", "rm -rf ../otro", "rm -rf /home/ana", "rm -rf /home/ana/web", "rm -rf /home", "rm -rf /usr", "rm --recursive /", "sudo rm -rf /", "sudo -u root rm -rf /", "ls && rm -rf ~"]) same(danger, verdict(danger, free), "danger");
for (const fine of ["rm -rf build", "rm -rf ./build", "rm x", "rm -f *", "rm -rf /home/ana/web/build", "rm -rf /home/ana/webs"]) same(fine, verdict(fine, free) == "danger" ? "danger" : "", "");

const offers: string[][] = [
  ["git status -s", "bash(git status:*)"], ["git -C x status", "bash(git -C x status)"], ["npm run build", "bash(npm run build:*)"], ["npm test", "bash(npm test:*)"], ["ls -la", "bash(ls:*)"], ["rm -r build", "bash(rm -r build)"], ["python3 a.py", "bash(python3 a.py)"], ["node -e 'a b'", "bash(node -e 'a b')"], ["sudo ls", "bash(sudo ls)"], ["/bin/rm x", "bash(/bin/rm x)"], ["cargo test", "bash(cargo test:*)"]
];
for (const one of offers) {
  const words: string[] = parseScript(one[0]).commands[0].words;
  same("regla para " + one[0], ruleFor(words), one[1]);
  same("y la permite: " + one[0], verdict(one[0], rules("allow " + one[1])), "allow");
}

const paths: string[][] = [
  [".env", ".env", "sí"], [".env", "a/b/.env", "sí"], [".env", ".envrc", "no"], ["*.ts", "a/b.ts", "sí"], ["src/*.ts", "src/a.ts", "sí"], ["src/*.ts", "src/a/b.ts", "no"], ["src/**", "src/a/b.ts", "sí"], ["src", "src/a/b.ts", "sí"], ["src/", "src/a", "sí"], ["src/**/*.ts", "src/b.ts", "sí"], ["docs/**", "docsx/a", "no"], ["?.ts", "a.ts", "sí"], ["**", "x/y", "sí"]
];
for (const one of paths) same(one[0] + " con " + one[1], pathMatches(one[0], one[1]) ? "sí" : "no", one[2]);

same("globRegex *.ts", globRegex("*.ts"), "^(.*/)?[^/]*\\.ts$");
same("globRegex src/**/*.{ts,tsx}", globRegex("src/**/*.{ts,tsx}"), "^src/(.*/)?[^/]*\\.(ts|tsx)$");

// Cómo va una orden: línea del descriptor 3 → lo que se enseña ("" si no es un aviso)
const steps: string[][] = [
  ["45 compilando", "45|compilando"], ["- descargando el modelo", "-1|descargando el modelo"], ["0 a", "0|a"], ["250 a", "100|a"],
  ["env: no existe", ""], ["45", ""], ["45 ", ""], ["4x a", ""], ["", ""], ["1000 a", ""]
];
for (const one of steps) {
  const said: Step = parseStep(one[0]);
  same("aviso «" + one[0] + "»", said.text.length > 0 ? `${said.percent}|${said.text}` : "", one[1]);
}
same("clock 5", clock(5), "0:05");
same("clock 83", clock(83), "1:23");
same("clock 3723", clock(3723), "1:02:03");

print(failures == 0 ? "ok   reglas de permisos (" + numberToString(cases.length + paths.length) + " casos)" : numberToString(failures) + " fallo(s)");
exitProcess(failures == 0 ? 0 : 1);
