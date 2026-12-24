import test from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// Los archivos se importan entre sí sin extensión (los une Vite): aquí se le añade.
register("data:text/javascript," + encodeURIComponent(`export async function resolve(s, c, n) { try { return await n(s, c); } catch (e) { if (!s.startsWith(".")) throw e; for (const x of [".ts", ".tsx"]) { try { return await n(s + x, c); } catch {} } throw e; } }`));
const data = new Map();
globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, String(v)), removeItem: (k) => void data.delete(k) };

const { parseBackup, place, toPending } = await import("../helpers/backup.ts");
const song = (id, file) => ({ id, file: { name: file }, meta: { title: "Uno", artist: "Banda", album: "", duration: 200 } });
const text = (extra) => JSON.stringify({ app: "JJMusik", v: 1, songs: { viejo: { file: "uno.mp3", title: "Uno", artist: "Banda", duration: 200 } }, favorites: ["viejo"], ...extra });

test("los recortes viajan en la copia y encuentran su canción en otro teléfono", () => {
  const b = parseBackup(text({ trims: { viejo: { from: 12, to: 190 }, roto: { from: "x" }, nada: { from: 0 } } }));
  assert.deepEqual(b.trims, { viejo: { from: 12, to: 190 } });
  const r = place(toPending(b), [song("nuevo", "uno.mp3")], { favorites: [], playlists: [], ratings: {} });
  assert.deepEqual(r.trims, [["nuevo", { from: 12, to: 190 }]]);
  assert.deepEqual(r.favorites, ["nuevo"]);
});
test("una copia de antes de los recortes sigue sirviendo", () => {
  const b = parseBackup(text({}));
  assert.deepEqual(b.trims, {});
  const old = toPending(b);
  delete old.trims;
  assert.deepEqual(place(old, [song("nuevo", "uno.mp3")], { favorites: [], playlists: [], ratings: {} }).trims, []);
});
