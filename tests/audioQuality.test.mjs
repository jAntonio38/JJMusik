import test from "node:test";
import assert from "node:assert/strict";
import { audioQuality } from "../helpers/audioQuality.ts";
const base = { codec: "FLAC", lossless: true, bitrate: 900000, sampleRate: 48000, channels: 2, mixerRate: 48000, eq: false, speed: false, volume: 1, bluetooth: false };
const q = (p) => audioQuality({ ...base, ...p });
test("sin pérdida y sin cambios: 100", () => assert.deepEqual([q({}).score, q({}).word, q({}).losses.length], [100, "Excelente", 0]));
test("AAC 256 a 44.1 en el altavoz (el caso del video)", () => {
  const r = q({ codec: "AAC", lossless: false, bitrate: 256000, sampleRate: 44100 });
  assert.equal(r.score, 92);
  assert.equal(r.word, "Muy buena");
  assert.equal(r.losses.length, 2);
});
test("más kbps nunca baja la nota", () => {
  let last = 0;
  for (let k = 32; k <= 400; k += 8) {
    const s = q({ codec: "MP3", lossless: false, bitrate: k * 1000 }).score;
    assert.ok(s >= last, `${k}`);
    last = s;
  }
});
test("MP3 de 128 es básica", () => assert.equal(q({ codec: "MP3", lossless: false, bitrate: 128000 }).word, "Básica"));
test("LDAC > AAC > SBC", () => {
  const f = (name, tier, quality) => q({ bluetooth: true, link: { name, tier, quality } }).score;
  assert.ok(f("LDAC", "hi", "990 kbps (máxima calidad)") > f("AAC", "good") && f("AAC", "good") > f("SBC", "basic"));
});
test("Bluetooth sin permiso: lo marca como estimado", () => assert.equal(q({ bluetooth: true, link: null }).estimated, true));
test("sin datos no inventa", () => assert.equal(q({ codec: "MP3", lossless: false, bitrate: undefined }), null));
test("siempre entre 5 y 100", () => {
  const r = q({ codec: "MP3", lossless: false, bitrate: 32000, sampleRate: 96000, channels: 6, eq: true, speed: true, volume: 0.1, bluetooth: true, link: { name: "SBC", tier: "basic" } });
  assert.ok(r.score >= 5 && r.score < 30);
});
