import test from "node:test";
import assert from "node:assert/strict";
import { cleanTrim, stepOf, toFile, toView, viewLength } from "../helpers/trims.ts";
import { findCuts, LEVEL_STEP } from "../helpers/introScan.ts";

test("limpia lo guardado", () => {
  for (const x of [null, 1, "a", {}, { from: 0 }, { from: -3 }, { from: "x", skip: [[1]] }]) assert.equal(cleanTrim(x), null);
  assert.deepEqual(cleanTrim({ from: 5, to: 7 }), { from: 5 });
  assert.deepEqual(cleanTrim({ from: 10, to: 100, skip: [[50, 60], [55, 70], [2, 12], [99, 200], [80, 80.1]] }), { from: 10, to: 100, skip: [[10, 12], [50, 70], [99, 100]] });
});
test("del archivo a lo que se ve, ida y vuelta", () => {
  const t = { from: 12, to: 200, skip: [[60, 75]] };
  assert.deepEqual([0, 12, 60, 70, 75, 100, 200, 220].map((x) => toView(t, x)), [0, 0, 48, 48, 48, 73, 173, 173]);
  for (let v = 0; v <= 173; v += 0.5) assert.ok(Math.abs(toView(t, toFile(t, v)) - v) < 1e-9, String(v));
  assert.equal(viewLength(t, 220), 173);
  assert.equal(viewLength(null, 220), 220);
  assert.equal(toView(null, 5), 5);
});
test("salta, termina y avisa cuánto falta", () => {
  const t = { from: 12, to: 200, skip: [[60, 75]] };
  assert.deepEqual(stepOf(t, 0), { jump: 12 });
  assert.deepEqual(stepOf(t, 12), { next: 48 });
  assert.deepEqual(stepOf(t, 60), { jump: 75 });
  assert.deepEqual(stepOf(t, 75), { next: 125 });
  assert.deepEqual(stepOf(t, 200), { end: true });
  assert.deepEqual(stepOf({ from: 3 }, 50), { next: Infinity });
  // Nunca se queda saltando en el mismo sitio.
  for (const [a, b] of t.skip) assert.ok(!("jump" in stepOf(t, b)), `${a}`);
});

/** Música salvo donde se diga otra cosa. */
const scene = (dur, parts) => {
  const frames = [];
  for (let t = 0.49; t < dur; t += 0.4875) {
    const p = parts.find(([a, b]) => t >= a && t < b)?.[2] ?? "music";
    frames.push({ t, speech: p === "speech" ? 0.9 : p === "rap" ? 0.8 : 0, sing: 0, music: p === "music" ? 0.95 : p === "rap" ? 0.75 : 0.02, noise: p === "noise" ? 0.6 : 0.02 });
  }
  const level = new Float32Array(Math.floor(dur / LEVEL_STEP)).fill(-16);
  for (const [a, b, p] of parts) for (let i = Math.round(a / LEVEL_STEP); i < b / LEVEL_STEP; i++) level[i] = p === "quiet" ? -90 : p === "speech" ? -22 : -16;
  return [frames, level, dur];
};
const near = (c, a, b) => assert.ok(Math.abs(c.from - a) < 1 && Math.abs(c.to - b) < 1, JSON.stringify(c));
test("intro y final hablados", () => {
  const c = findCuts(...scene(200, [[0, 14, "speech"], [180, 200, "speech"]]));
  assert.equal(c.length, 2);
  near(c[0], 0, 14);
  near(c[1], 180, 200);
  assert.ok(c.every((x) => x.sure && x.kind === "voz"));
});
test("una canción limpia, una rapeada y una muy corta no se tocan", () => {
  assert.deepEqual(findCuts(...scene(200, [])), []);
  assert.deepEqual(findCuts(...scene(200, [[0, 60, "rap"]])), []);
  assert.deepEqual(findCuts(...scene(20, [[0, 5, "speech"]])), []);
});
test("la duración original manda", () => {
  const s = scene(200, [[0, 14, "speech"]]);
  assert.equal(findCuts(...s, 200)[0].sure, false, "si dura igual, la voz es parte de la canción");
  assert.equal(findCuts(...s, 186)[0].sure, true);
  // Intro musical: sobran 20 s y hay una pausa justo ahí.
  const m = scene(200, [[19.6, 20.4, "quiet"]]);
  const c = findCuts(...m, 180);
  assert.equal(c.length, 1);
  near(c[0], 0, 20);
  assert.deepEqual([c[0].kind, c[0].sure], ["duracion", false]);
});
test("lo de en medio se sugiere, pero nunca marcado", () => {
  const c = findCuts(...scene(200, [[90, 104, "speech"]]));
  assert.deepEqual(c.map((x) => [x.where, x.sure]), [["medio", false]]);
});
