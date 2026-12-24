import test from "node:test";
import assert from "node:assert/strict";
import { describeRecipe, loudness, measure, recipeFor } from "../helpers/enhance.ts";

const rate = 44100;
const tone = (hz, amp, secs = 8) => Float32Array.from({ length: rate * secs }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / rate));
test("volumen según la norma", () => {
  // Un tono de 997 Hz a tope en un canal son −3.01 LUFS (BS.1770).
  assert.ok(Math.abs(loudness([tone(997, 1)], rate) + 3.01) < 0.05);
  assert.ok(Math.abs(loudness([tone(997, 0.1), tone(997, 0.1)], rate) + 20) < 0.06);
  // El silencio no baja la media.
  const half = new Float32Array(rate * 16);
  half.set(tone(997, 0.1));
  assert.ok(Math.abs(loudness([half], rate) + 23.01) < 0.3);
});
test("el silencio no se mide", () => assert.equal(measure([new Float32Array(rate * 8)], rate), null));
const normal = { lufs: -12, peak: -1, bass: 5, mud: 3, presence: -4, air: -10, top: 20000 };
test("una canción equilibrada no se toca", () => {
  const r = recipeFor(normal, "media");
  assert.deepEqual(r, { gain: 0, bass: 0, mud: 0, presence: 0, air: 0, spark: 0 });
  assert.deepEqual(describeRecipe(r), []);
});
test("los ajustes van en la dirección correcta y con tope", () => {
  assert.ok(recipeFor({ ...normal, air: -22 }, "media").air > 0);
  assert.ok(recipeFor({ ...normal, bass: 16 }, "media").bass < 0);
  assert.ok(recipeFor({ ...normal, top: 15500 }, "media").spark > 0);
  assert.equal(recipeFor({ ...normal, lufs: -30, peak: -20 }, "media").gain, 7);
  // Con picos altos sube menos.
  assert.equal(recipeFor({ ...normal, lufs: -20, peak: 0 }, "media").gain, 3);
  for (const s of ["suave", "media", "fuerte"])
    for (const v of [-60, -20, 0, 20, 60]) {
      const r = recipeFor({ ...normal, lufs: v - 20, bass: v, mud: v, presence: v, air: v }, s);
      for (const [k, x] of Object.entries(r)) assert.ok(Number.isFinite(x) && Math.abs(x) <= 9, `${s} ${v} ${k} ${x}`);
      for (const k of ["bass", "mud", "presence", "air"]) assert.ok(Math.abs(r[k]) <= 4.5);
    }
});
