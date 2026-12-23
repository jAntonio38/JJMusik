// Etiquetas cambiadas por el usuario (título, artista, álbum…). Se guardan solo en JJMusik:
// el archivo de música no se toca, y siempre se puede volver a lo que trae el archivo.
import type { TrackMeta } from "./readTrackMeta";

export interface Tags {
  title: string;
  artist: string;
  album: string;
  albumArtist?: string;
  genre?: string;
  year?: number;
}

export const EDITS_KEY = "jjmusik-etiquetas";

export const tagsOf = (m: TrackMeta): Tags => ({
  title: m.title,
  artist: m.artist,
  album: m.album,
  albumArtist: m.albumArtist,
  genre: m.genre,
  year: m.year,
});

export const sameTags = (a: Tags, b: Tags) =>
  a.title === b.title &&
  a.artist === b.artist &&
  a.album === b.album &&
  (a.albumArtist ?? "") === (b.albumArtist ?? "") &&
  (a.genre ?? "") === (b.genre ?? "") &&
  (a.year ?? 0) === (b.year ?? 0);

/** Deja solo datos válidos (lo guardado o lo que viene de una copia de seguridad). */
export function readTags(v: unknown): Tags | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const text = (x: unknown) => (typeof x === "string" ? x.trim().slice(0, 300) : "");
  const title = text(o.title);
  if (!title) return null;
  const year = Number(o.year);
  return {
    title,
    artist: text(o.artist) || "Artista desconocido",
    album: text(o.album),
    albumArtist: text(o.albumArtist) || undefined,
    genre: text(o.genre) || undefined,
    year: Number.isInteger(year) && year > 0 && year < 3000 ? year : undefined,
  };
}

let edits: Map<string, Tags> | null = null;

function load(): Map<string, Tags> {
  if (edits) return edits;
  edits = new Map();
  try {
    const raw = JSON.parse(localStorage.getItem(EDITS_KEY) ?? "{}") as Record<string, unknown>;
    for (const [id, v] of Object.entries(raw)) {
      const t = readTags(v);
      if (t) edits.set(id, t);
    }
  } catch {
    // Dañado: se empieza sin cambios (los archivos conservan sus etiquetas).
  }
  return edits;
}

/** Guarda los cambios; `null` = volver a lo que trae el archivo. Devuelve si se pudo guardar. */
export function putEdits(changes: Iterable<[string, Tags | null]>): boolean {
  const map = load();
  for (const [id, t] of changes) {
    if (t) map.set(id, t);
    else map.delete(id);
  }
  try {
    localStorage.setItem(EDITS_KEY, JSON.stringify(Object.fromEntries(map)));
    return true;
  } catch {
    return false;
  }
}

export const getEdit = (id: string) => load().get(id);
export const allEdits = () => Object.fromEntries(load());

/** Pone los cambios del usuario sobre lo que dice el archivo. */
export function withEdit(id: string, meta: TrackMeta): { meta: TrackMeta; original?: Tags } {
  const e = load().get(id);
  return e ? { meta: { ...meta, ...e }, original: tagsOf(meta) } : { meta };
}
