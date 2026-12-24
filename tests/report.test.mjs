import test from "node:test";
import assert from "node:assert/strict";
import { fullReport, scrub, SHORT, shortReport } from "../helpers/reportText.ts";

const base = { what: "Se cierra al guardar", version: "32", device: "OnePlus X · Android 17", facts: ["Canciones: 523"], log: Array.from({ length: 80 }, (_, i) => `10:00:${i}  paso número ${i}`) };
test("no salen rutas, documentos ni correos", () => {
  const s = scrub('error content://com.android/tree/Mi%20Musica/x.mp3 y "/storage/emulated/0/Music/Ana y yo.mp3" de ana.p@ejemplo.com');
  assert.ok(!/Ana|ana\.p|Musica|emulated/.test(s), s);
  assert.equal(scrub("sonando, 3 s en 1:20"), "sonando, 3 s en 1:20");
});
test("el completo lo lleva todo y el corto cabe en un mensaje con foto", () => {
  const f = fullReport(base);
  for (const x of ["Se cierra al guardar", "OnePlus X", "Canciones: 523", "paso número 0", "paso número 79"]) assert.ok(f.includes(x), x);
  const s = shortReport({ ...base, what: "a".repeat(3000) });
  assert.ok(s.length <= SHORT, String(s.length));
  assert.ok(s.includes("paso número 79") && !s.includes("paso número 0\n"), "quedan los pasos más recientes");
  assert.ok(!fullReport({ ...base, log: undefined }).includes("Registro"));
});
test("del cierre queda la causa y luego los últimos pasos, sin repetir", () => {
  const crash = `• 24/12 FALLO JAVA\n\nError Java en main:\njava.lang.RuntimeException: android.os.TransactionTooLargeException: data parcel size 1441964\n${"\tat algo\n".repeat(200)}`;
  const s = shortReport({ ...base, crash });
  assert.ok(s.length <= SHORT && s.includes("TransactionTooLargeException") && s.includes("paso número 79") && !s.includes("at algo"), s);
  const f = fullReport({ ...base, crash });
  assert.equal(f.split("OnePlus X").length, 2);
  assert.equal(f.split("paso número 79").length, 2);
});
