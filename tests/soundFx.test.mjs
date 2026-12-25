import test from "node:test";
import assert from "node:assert/strict";
import { cleanFx, cleanTempo } from "../helpers/soundFx.ts";

test("los ajustes guardados raros vuelven a lo normal", () => {
  for (const v of [null, 1, "x", {}, { pitch: "3", space: "4d" }, { pitch: NaN }]) assert.deepEqual(cleanFx(v), { pitch: 0, space: "off" });
  assert.deepEqual(cleanFx({ pitch: 99, space: "8d" }), { pitch: 6, space: "8d" });
  assert.deepEqual(cleanFx({ pitch: -2.4, space: "3d" }), { pitch: -2.5, space: "3d" });
});
test("el tempo va de 5 en 5 y no arrastra decimales", () => {
  let r = 1;
  for (let i = 0; i < 40; i++) r = cleanTempo(r + 0.05);
  assert.equal(r, 2);
  for (let i = 0; i < 60; i++) r = cleanTempo(r - 0.05);
  assert.equal(r, 0.5);
  assert.equal(cleanTempo(1.0000001), 1);
});
