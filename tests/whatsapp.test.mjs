// build/whatsapp-bridge contra el WhatsApp de mentira de la librería: lo que cuenta por su salida
// y lo que atiende en su carpeta. La parte de la pantalla está en tui_test.py. Lo lanza test.sh
// con WORLD (tests/world.mjs de la librería) y BUILD (donde está signal_peer compilado).
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { createInterface } from "node:readline";

const { ana, anaLid, delivered, hex, link, openFrom, until, world } = await import(process.env.WORLD);
const { N, child, pb, unpb } = await import(join(dirname(process.env.WORLD), "fake.mjs"));

class Bridge {
  constructor(server, home) {
    this.lines = []; this.log = ""; this.folder = join(home, ".pro-agent/whatsapp");
    this.process = spawn(new URL("../build/whatsapp-bridge", import.meta.url).pathname, { env: { ...process.env, HOME: home, PRO_AGENT_WHATSAPP_URL: server.url, PRO_AGENT_WHATSAPP_ROOT: hex(server.root.pub) } });
    // Los estados como los da el bot de la librería: el tipo y el resto.
    createInterface({ input: this.process.stdout }).on("line", l => { const p = l.split("\t"); this.lines.push(p[0] === "state" ? [p[1].split(" ")[0], p[1].slice(p[1].indexOf(" ") + 1)] : p); });
    this.process.stderr.on("data", d => { this.log += d; }); this.done = new Promise(end => this.process.on("exit", end));
  }
  async line(kind, test = () => true, ms) { const l = await until("línea " + kind + "\n" + JSON.stringify(this.lines) + this.log, () => this.lines.find(x => x[0] === kind && test(x)), ms); this.lines.splice(this.lines.indexOf(l), 1); return l; }
  read(name) { return readFileSync(join(this.folder, name), "utf8"); }
  put(id, to, text) { const p = join(this.folder, "out", id); writeFileSync(p + ".tmp", to + "\n" + text); renameSync(p + ".tmp", p + ".req"); }
  async result(id) { const p = join(this.folder, "out", id + ".res"); await until("resultado de " + id, () => existsSync(p), 15000); const r = readFileSync(p, "utf8"); rmSync(p); return r; }
}

test("vincular, contar lo que llega, enviar y desvincular", { timeout: 120000 }, async t => {
  const w = await world(), home = mkdtempSync(join(tmpdir(), "puente-"));
  mkdirSync(join(home, ".pro-agent/whatsapp/out"), { recursive: true }); writeFileSync(join(home, ".pro-agent/whatsapp/on"), ""); writeFileSync(join(home, ".pro-agent/whatsapp/out/viejo.req"), ana + "\nno se manda");
  let b = new Bridge(w.server, home);
  t.after(() => { b.process.kill(); w.stop(); rmSync(home, { recursive: true, force: true }); });

  await until("el código en un fichero", () => existsSync(join(b.folder, "qr.svg")));
  assert.match(b.read("qr.svg"), /^<svg .*<\/svg>\n$/s); assert.equal(b.read("state"), "linking"); assert.equal(statSync(b.folder).mode & 0o777, 0o700);
  await link(w, b, { name: "pro-agent" });
  assert.equal(b.read("state"), "connected 34600000001@s.whatsapp.net"); assert.ok(!existsSync(join(b.folder, "qr.svg")));

  // Enviar, en orden y con lo que haga falta de texto.
  b.put("1", "+34600000002", "hola\t\\n 'ñ'\nsegunda"); const first = await delivered(w, "hola\t\\n 'ñ'\nsegunda"); assert.equal(await b.result("1"), "ok " + first.attrs.id);
  b.put("2", "+34699999999", "x"); assert.match(await b.result("2"), /^error .*no está en WhatsApp/);

  // Lo que llega va en una línea y sin secuencias de control.
  const phone = w.peer("999@lid");
  w.connection.send(N("message", { from: ana, sender_lid: anaLid, id: "M1", type: "text", t: "1766390002", notify: "A\x1b[2Jna\t" }, [await phone.enc(pb([1, "una\\\ndos\t\x1b]0;x\x07 €"]))]));
  assert.deepEqual((await b.line("message")).slice(1), [ana, "A [2Jna ", "0", "text", "una\\\\\\ndos  ]0;x  €"]);

  // El chat contigo: lo que escribes en el móvil llega, y se te contesta ahí.
  const own = w.peer("555@lid"), me = "34600000001@s.whatsapp.net";
  await openFrom(w, own).catch(() => {});
  w.connection.send(N("message", { from: "555@lid", recipient: "555@lid", id: "Y1", type: "text", t: "1766390005" }, [await own.enc(pb([31, pb([1, "555@lid"], [2, pb([1, "nota"])])]))]));
  assert.deepEqual((await b.line("message")).slice(1), [me, "", "1", "text", "nota"]);
  b.put("3", "+34600000001", "a mí");
  const n = await w.next("mensaje a mí", x => x.tag === "message"); assert.equal(n.attrs.to, "555@lid");
  assert.deepEqual(child(n, "participants").content.map(x => x.attrs.jid), ["555@lid"], "a mi móvil y no a este mismo dispositivo");
  const got = await own.read(child(n, "participants").content[0].content[0]); assert.equal(unpb(unpb(got[31])[2])[1].toString(), "a mí");
  w.connection.send(N("ack", { class: "message", id: n.attrs.id, from: n.attrs.to, t: "1766390001" })); assert.match(await b.result("3"), /^ok /);

  // Apagar no desvincula; desvincular borra las claves.
  rmSync(join(b.folder, "on")); await b.line("off"); assert.equal(await b.done, 0);
  writeFileSync(join(b.folder, "on"), ""); b = new Bridge(w.server, home); await b.line("connected"); assert.equal(b.lines.filter(l => l[0] === "qr").length, 0);
  writeFileSync(join(b.folder, "unlink"), ""); await b.line("off"); assert.equal(await b.done, 0);
  assert.ok(!existsSync(join(b.folder, "on")) && !existsSync(join(b.folder, "unlink")));
  assert.deepEqual(existsSync(join(b.folder, "account")) ? readdirSync(join(b.folder, "account")) : [], []);
  assert.deepEqual(w.errors, []); assert.equal(b.log, "");
});
