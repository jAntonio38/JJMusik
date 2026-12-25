import test from "node:test";
import assert from "node:assert/strict";
import { splitNote, unseenNotes } from "../helpers/whatsNew.ts";

const all = [35, 34, 33, 32, 31].map((v) => ({ version: String(v), notes: [`n${v}`] }));
const got = (...a) => unseenNotes(all, ...a).map((r) => r.version);
test("enseña solo lo que falta por ver, una vez", () => {
  assert.deepEqual(got("33", "32", false), ["33"]);
  assert.deepEqual(got("33", "33", false), []);
  assert.deepEqual(got("35", "31", false), ["35", "34", "33"]);
  // Quien viene de una versión que aún no lo apuntaba.
  assert.deepEqual(got("33", null, false), ["33"]);
});
test("no molesta en instalaciones nuevas, al volver atrás ni sin versión", () => {
  assert.deepEqual(got("33", null, true), []);
  assert.deepEqual(got("32", "33", false), []);
  assert.deepEqual(got("", null, false), []);
});
test("las de prueba enseñan la que preparan", () => {
  assert.deepEqual(got("32.97", null, false), ["33"]);
  assert.deepEqual(got("32.97", "32", false), ["33"]);
  assert.deepEqual(got("32.98", "32.97", false), ["33"]);
  assert.deepEqual(got("33", "32.98", false), ["33"]);
});
test("separa el título de la explicación", () => {
  assert.deepEqual(splitNote("Tempo y tono: haz la canción más lenta."), ["Tempo y tono", "Haz la canción más lenta."]);
  assert.deepEqual(splitNote("La app avisa de cada versión."), ["", "La app avisa de cada versión."]);
});
