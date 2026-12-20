// Cómo se ordenan las canciones de la lista (y en qué orden suenan).
import type { Track } from "./usePlayer";

export type SortMode = "manual" | "title" | "artist" | "album" | "recent" | "oldest" | "duration" | "plays" | "year";

export const SORT_OPTIONS: { id: SortMode; label: string; short: string }[] = [
  { id: "manual", label: "Orden de la lista", short: "Lista" },
  { id: "title", label: "Título (A–Z)", short: "A–Z" },
  { id: "artist", label: "Artista (A–Z)", short: "Artista" },
  { id: "album", label: "Álbum (A–Z)", short: "Álbum" },
  { id: "recent", label: "Añadidas recientemente", short: "Recientes" },
  { id: "oldest", label: "Añadidas primero", short: "Antiguas" },
  { id: "year", label: "Año (más nuevo primero)", short: "Año" },
  { id: "duration", label: "Duración (más larga primero)", short: "Duración" },
  { id: "plays", label: "Más escuchadas", short: "Escuchadas" },
];

export const isSortMode = (v: unknown): v is SortMode => SORT_OPTIONS.some((o) => o.id === v);

const coll = new Intl.Collator("es", { numeric: true, sensitivity: "base" });

/** Devuelve una copia ordenada; "manual" deja el orden tal cual. */
export function sortTracks(list: Track[], mode: SortMode, plays: (id: string) => number): Track[] {
  if (mode === "manual" || list.length < 2) return list;
  const pos = new Map(list.map((t, i) => [t.id, i]));
  const added = (t: Track) => t.meta.addedAt ?? pos.get(t.id) ?? 0;
  const byTitle = (a: Track, b: Track) => coll.compare(a.meta.title, b.meta.title);
  const byAlbum = (a: Track, b: Track) =>
    coll.compare(a.meta.album || "\uffff", b.meta.album || "\uffff") ||
    coll.compare(a.file.name, b.file.name);
  const cmp: Record<Exclude<SortMode, "manual">, (a: Track, b: Track) => number> = {
    title: byTitle,
    artist: (a, b) => coll.compare(a.meta.artist, b.meta.artist) || byAlbum(a, b),
    album: byAlbum,
    recent: (a, b) => added(b) - added(a),
    oldest: (a, b) => added(a) - added(b),
    year: (a, b) => (b.meta.year ?? 0) - (a.meta.year ?? 0) || byAlbum(a, b),
    duration: (a, b) => b.meta.duration - a.meta.duration || byTitle(a, b),
    plays: (a, b) => plays(b.id) - plays(a.id) || byTitle(a, b),
  };
  return [...list].sort((a, b) => cmp[mode](a, b) || (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0));
}
