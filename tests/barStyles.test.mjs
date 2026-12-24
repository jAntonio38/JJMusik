import test from "node:test";
import assert from "node:assert/strict";
import { BAR_STYLES, barTint, createBarPainter, parseBarChoice } from "../helpers/barStyles.ts";

test("lo guardado dañado o de otro visualizador vuelve a Clásico", () => {
  const base = { bars: "clasico", circle: "clasico", cover: "clasico" };
  for (const raw of [null, "", "{", "null", "[]", '"x"', '{"bars":"nada","circle":5}']) assert.deepEqual(parseBarChoice(raw), base);
  assert.deepEqual(parseBarChoice('{"bars":"neon","cover":"simetrico","circle":"retro"}'), { bars: "neon", circle: "retro", cover: "clasico" });
});

/** Lienzo de mentira: solo comprueba que nunca se le pidan medidas imposibles. */
const canvas = () => {
  let calls = 0;
  const check = (name) => (...a) => {
    calls++;
    for (const x of a) if (typeof x === "number") assert.ok(Number.isFinite(x), `${name}(${a})`);
    if (name === "arc" || name === "createRadialGradient") assert.ok(a.every((x) => typeof x !== "number" || Number.isFinite(x)) && (name !== "arc" || a[2] >= 0), `${name}(${a})`);
    return { addColorStop() {} };
  };
  return [new Proxy({}, { get: (t, k) => (k in t ? t[k] : (t[k] = check(String(k)))), set: (t, k, v) => ((t[k] = v), true) }), () => calls];
};

test("todos los estilos dibujan en cualquier tamaño, con silencio y a todo volumen", () => {
  assert.equal(BAR_STYLES.length, 14);
  for (const s of BAR_STYLES.filter((x) => x.id !== "clasico")) {
    assert.equal(barTint(s.id).length, 2);
    for (const [w, h] of [[360, 280], [120, 80], [844, 390], [1600, 900], [1, 1]]) {
      const [g, calls] = canvas();
      const paint = createBarPainter(g);
      const min = Math.min(w, h);
      for (const level of [0, 255, 90]) {
        const f = { freq: new Uint8Array(1024).fill(level), bass: level / 255, pulse: level / 255, beat: level > 100, t: 3, dt: 0.016 };
        paint(s.id, f, { kind: "line", w, h, dpr: 2 });
        paint(s.id, f, { kind: "ring", w, h, dpr: 2, cx: w / 2, cy: h / 2, r: min * 0.22, up: min * 0.26, down: 0, angle: 1 });
      }
      assert.ok(calls() > 20, s.id);
    }
  }
});
