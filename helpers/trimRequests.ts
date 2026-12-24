// Abrir «Quitar lo que sobra» desde el menú de la canción o desde la biblioteca.
import { guessNames, worthFixing } from "./nameFix";
import { knownArtists } from "./tagRequests";
import { trimOf } from "./trims";
import type { Track } from "./usePlayer";

type Request = { ids: string[] | null };
const listeners = new Set<(r: Request) => void>();
export const onTrimRequest = (f: (r: Request) => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
/** Una canción, o `null` para revisar las que parecen de YouTube. */
export const requestTrim = (ids: string[] | null) => listeners.forEach((f) => f({ ids }));

const SEEN_KEY = "jjmusik-recortes-vistas";
/** Canciones que ya se escucharon: no hace falta repetirlas. */
export function heardBefore(): Set<string> {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
export function markHeard(ids: string[]) {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...new Set([...heardBefore(), ...ids])]));
  } catch {
    // Se volverán a revisar.
  }
}

/** Las que parecen bajadas de YouTube: por su nombre, aunque ya se lo hayan arreglado. */
export function fromYoutube(tracks: Track[]): Track[] {
  const known = knownArtists(tracks);
  const heard = heardBefore();
  return tracks.filter((t) => {
    if (heard.has(t.id) || trimOf(t.id) || t.meta.duration < 40 || t.meta.duration > 900) return false;
    if (t.meta.lossless) return false;
    const raw = { ...t.meta, ...(t.original ?? {}) };
    return worthFixing(raw, guessNames(raw, known, t.file.name)) || /\[[\w-]{11}\]|y2mate|yt1s|snaptube|ytmp3|savefrom|\bofficial\b|\boficial\b|\bvideo\b|\blyrics?\b|\bletra\b/i.test(t.file.name);
  });
}
