import { lyricsFromText, type Lyrics } from "./parseLrc";

interface Hit {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  duration?: number;
}

const pick = (h: Hit): Lyrics | null => {
  if (h.syncedLyrics) return lyricsFromText(h.syncedLyrics, "lrclib");
  if (h.plainLyrics) return lyricsFromText(h.plainLyrics, "lrclib");
  return null;
};

/**
 * Looks up lyrics (synced when available) on LRCLIB, a free public database.
 * Returns null when nothing is found; throws on network errors.
 */
export async function fetchLyrics(m: {
  title: string;
  artist: string;
  album: string;
  duration: number;
}): Promise<Lyrics | null> {
  const hasArtist = !!m.artist && m.artist !== "Artista desconocido";

  if (hasArtist) {
    const p = new URLSearchParams({
      track_name: m.title,
      artist_name: m.artist,
    });
    if (m.album) p.set("album_name", m.album);
    if (m.duration) p.set("duration", String(Math.round(m.duration)));
    const res = await fetch(`https://lrclib.net/api/get?${p}`);
    if (res.ok) {
      const found = pick((await res.json()) as Hit);
      if (found) return found;
    } else if (res.status !== 404) {
      throw new Error(`LRCLIB ${res.status}`);
    }
  }

  const q = new URLSearchParams(
    hasArtist ? { track_name: m.title, artist_name: m.artist } : { q: m.title },
  );
  const res = await fetch(`https://lrclib.net/api/search?${q}`);
  if (!res.ok) throw new Error(`LRCLIB ${res.status}`);
  const hits = (await res.json()) as Hit[];
  // La de duración más parecida: otra versión de la canción (en vivo, extendida) va a destiempo.
  const off = (h: Hit) => (m.duration && h.duration ? Math.abs(h.duration - m.duration) : 5);
  const best =
    hits.filter((h) => h.syncedLyrics).sort((a, b) => off(a) - off(b))[0] ??
    hits.find((h) => h.plainLyrics);
  return best ? pick(best) : null;
}