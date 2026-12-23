import test from "node:test";
import assert from "node:assert/strict";
import { heardTime, lyricIndex, lyricsFromText, parseLrc } from "../helpers/parseLrc.ts";
import { createAccent } from "../helpers/accent.ts";

const lines = [{ time: 1, text: "a" }, { time: 3, text: "b" }, { time: 3.5, text: "" }, { time: 9, text: "c" }];
test("la línea entra en su segundo, no antes", () => {
  assert.deepEqual([0, 0.9, 1, 2.9, 3, 3.6, 8.9, 100].map((t) => lyricIndex(lines, t)), [-1, -1, 0, 0, 1, 2, 2, 3]);
});
test("cuenta el retraso del sonido, la velocidad y el ajuste", () => {
  assert.equal(heardTime(10, 300, 1, 0).toFixed(3), "9.700");
  assert.equal(heardTime(10, 300, 2, 0).toFixed(3), "9.400");
  assert.equal(heardTime(10, 300, 1, 500).toFixed(3), "9.200");
  assert.equal(heardTime(10, 0, 1, -500).toFixed(3), "10.500");
});
test("[offset:] y tiempos por palabra", () => {
  const l = parseLrc("[ar:X]\n[offset:+500]\n[00:01.00]<00:01.00>Hola <00:01.50>mundo\n[00:04.00]Fin");
  assert.deepEqual(l, [{ time: 0.5, text: "Hola mundo" }, { time: 3.5, text: "Fin" }]);
  assert.equal(parseLrc("[offset:-250]\n[00:01.00]a\n[00:02.00]b")[0].time, 1.25);
  assert.equal(lyricsFromText("sin tiempos", "lrc").plain, "sin tiempos");
});

const run = (hits) => {
  const strong = createAccent();
  return hits.filter(([t, v]) => strong(v, t)).map(([t]) => t);
};
test("ritmo parejo: pocas ondas", () => {
  const hits = Array.from({ length: 120 }, (_, i) => [i * 500, 0.8 + (i % 3) * 0.01]);
  const n = run(hits).length;
  assert.ok(n >= 5 && n <= 14, `${n} en un minuto`);
});
test("marca los acentos y no los golpes normales", () => {
  const hits = Array.from({ length: 64 }, (_, i) => [i * 450, i % 8 === 0 ? 1 : 0.6]);
  assert.ok(run(hits).slice(1).every((t) => (t / 450) % 8 === 0));
  assert.ok(run(hits).length >= 5);
});
test("la entrada después de una parte tranquila sí sale", () => {
  const hits = [...Array.from({ length: 10 }, (_, i) => [i * 500, 0.7]), [12000, 0.7]];
  assert.ok(run(hits).includes(12000));
});
