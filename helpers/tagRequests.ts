// Abrir las hojas de etiquetas desde cualquier parte (menú de la canción, biblioteca…).
import { guessNames, plainKey, worthFixing } from "./nameFix";
import type { Track } from "./usePlayer";

type Request = { kind: "edit"; id: string } | { kind: "fix"; ids: string[] | null };
const listeners = new Set<(r: Request) => void>();
export const onTagRequest = (f: (r: Request) => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
/** Editar a mano las etiquetas de una canción. */
export const requestTagEdit = (id: string) => listeners.forEach((f) => f({ kind: "edit", id }));
/** Arreglar nombres: estas canciones, o `null` para revisar toda la biblioteca. */
export const requestNameFix = (ids: string[] | null) => listeners.forEach((f) => f({ kind: "fix", ids }));

const SKIP_KEY = "jjmusik-arreglo-omitir";
/** Canciones que el usuario dijo que están bien así. */
export function skipped(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(SKIP_KEY) ?? "[]");
    return new Set(Array.isArray(v) ? v : []);
  } catch {
    return new Set();
  }
}
export function skipFix(id: string) {
  try {
    localStorage.setItem(SKIP_KEY, JSON.stringify([...skipped().add(id)]));
  } catch {
    // Se volverá a sugerir.
  }
}

/** Artistas de canciones bien etiquetadas: ayudan a saber qué lado del guion es el artista. */
export const knownArtists = (tracks: Track[]) =>
  new Set(
    tracks
      .filter((t) => t.meta.album && plainKey(t.meta.album) !== plainKey(t.meta.artist) && plainKey(t.meta.album) !== plainKey(t.meta.title))
      .map((t) => plainKey(t.meta.artist)),
  );

/** Canciones con nombre de YouTube que aún no se han revisado. */
export function findSuspects(tracks: Track[]): string[] {
  const known = knownArtists(tracks);
  const skip = skipped();
  return tracks
    .filter((t) => !t.original && !skip.has(t.id) && worthFixing(t.meta, guessNames(t.meta, known, t.file.name)))
    .map((t) => t.id);
}
