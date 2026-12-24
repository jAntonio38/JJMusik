import test from "node:test";
import assert from "node:assert/strict";
import { exitKind, keepAliveTip, mayTell } from "../helpers/exitKind.ts";

const run = (exits, steps, javaError = "") => exitKind({ exits, steps, javaError });
const away = ["17:25:58.448  sonando", "17:26:12.537  app en segundo plano"];
const okill = "• 24/12 17:26:13  OTRO MOTIVO (estado 0, app.jjmusik.reproductor, memoria 0 MB)\n  [UNKNOWN] o-kill(40)";
test("el cierre de OnePlus al salir no es un fallo nuestro", () => {
  assert.deepEqual(run(okill, away), { tell: true, killed: true, crash: false, inBackground: true, wasPlaying: true, quick: true });
  assert.equal(run(okill.replace("17:26:13", "18:10:00"), away).quick, false);
});
test("en pausa no se dice nada", () => {
  assert.equal(run(okill, ["17:25:58  sonando", "17:26:01  pausa", "17:26:12  app en segundo plano"]).tell, false);
  assert.equal(run("• 24/12 17:26:13  SIN MEMORIA (x)", ["17:26:01  pausa", "17:26:12  app en segundo plano"]).tell, false);
});
test("liberar memoria detrás es normal; delante, no", () => {
  const j = "La vista se reinició: Android cerró el motor de la página para liberar memoria.";
  assert.equal(run("", ["17:00:00  pausa", "17:26:12  app en segundo plano"], j).tell, false);
  assert.equal(run("", ["17:00:00  pausa", "17:26:12  app al frente"], j).killed, false);
});
test("los fallos de verdad siempre se pueden reportar", () => {
  const idle = ["13:17:50  app abierta"];
  for (const [e, j] of [["FALLO JAVA (estado 0)", ""], ["FALLO NATIVO", ""], ["APP CONGELADA (ANR)", ""], ["", "Error Java en main"], ["SIN MEMORIA", ""], ["FALLO AL INICIAR", ""]]) {
    const k = run(`• 24/12 13:18:16  ${e}`, idle, j);
    assert.ok(k.tell && !k.killed, e || j);
  }
  // También si pasó con la app en segundo plano.
  assert.equal(run("• 24/12 17:26:13  FALLO NATIVO", away).killed, false);
});
test("el consejo va con la marca", () => {
  assert.match(keepAliveTip("OnePlus CPH2747 · Android 17"), /Permitir actividad/);
  assert.match(keepAliveTip("Xiaomi 14"), /Inicio automático/);
  assert.match(keepAliveTip("samsung SM-S921B"), /Sin restringir/);
  assert.ok(keepAliveTip("Marca Rara X").length > 20);
});
test("no se repite cada vez", () => {
  const day = 86400_000;
  let raw = null;
  const seen = [];
  for (let d = 0; d < 60; d++) {
    const r = mayTell(raw, 1e12 + d * day);
    raw = r.next;
    if (r.yes) seen.push(d);
  }
  assert.deepEqual(seen, [0, 8, 16]);
  assert.equal(mayTell("{roto", 1e12).yes, true);
});
