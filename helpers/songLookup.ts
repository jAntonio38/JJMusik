// Busca una canción en internet (iTunes y, si no está, MusicBrainz) para completar álbum, año,
// género y portada. Solo se envían el título y el artista, y solo cuando el usuario lo pide.
import { getJson, similar } from "./coverHd";
import { nice, plainKey, searchTitle, UNKNOWN, versionMark } from "./nameFix";
import type { Tags } from "./tagEdits";

export interface SongMatch {
  tags: Tags;
  /** Portada grande y miniatura. */
  cover?: string;
  thumb?: string;
  source: "iTunes" | "MusicBrainz";
  /** Lo que dura la original, en segundos. */
  secs?: number;
  /** 0 a 1. */
  score: number;
}

interface ItunesSong {
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  collectionArtistName?: string;
  releaseDate?: string;
  primaryGenreName?: string;
  artworkUrl100?: string;
  trackTimeMillis?: number;
}

const big = (u: string, px: number) => u.replace(/\/\d+x\d+(bb)?(-\d+)?\.(jpg|png|webp)$/, `/${px}x${px}bb.jpg`);
/** Recopilatorios y versiones de otros: se dejan para el final. */
const POOR = /karaoke|tribute|made famous|in the style|cover version|\bhits\b|éxitos|greatest|best of|lo mejor|compilation|now that/i;
const guestless = (s: string) => s.replace(/\s*[([]?\b(feat|ft)\b\.?[^)\]]*[)\]]?/i, "").trim();

const country = () => {
  try {
    return new Intl.Locale(navigator.language).region ?? "MX";
  } catch {
    return "MX";
  }
};

function rate(title: string, artist: string, wantTitle: string, wantArtist: string, secs: number, songSecs?: number) {
  const a = wantArtist === UNKNOWN ? 0.5 : Math.max(similar(artist, wantArtist), plainKey(artist).includes(plainKey(wantArtist)) ? 0.8 : 0);
  const b = similar(guestless(title), wantTitle);
  if (a < 0.5 || b < 0.6) return 0;
  let s = a * 0.45 + b * 0.55;
  // Los videos traen intro: se perdona hasta medio minuto.
  if (secs > 0 && songSecs) s -= Math.min(0.3, Math.max(0, Math.abs(secs - songSecs) - 8) / 200);
  return s;
}

async function itunes(title: string, artist: string, secs: number): Promise<SongMatch | null> {
  const want = searchTitle(title);
  const term = `${artist === UNKNOWN ? "" : artist} ${want}`.trim();
  const r = await getJson<{ results?: ItunesSong[] }>(
    `https://itunes.apple.com/search?${new URLSearchParams({ term, media: "music", entity: "song", limit: "15", country: country(), lang: "es_mx" })}`,
  );
  let best: SongMatch | null = null;
  for (const i of r.results ?? []) {
    if (!i.trackName || !i.artistName) continue;
    let score = rate(i.trackName, i.artistName, want, artist, secs, i.trackTimeMillis ? i.trackTimeMillis / 1000 : undefined);
    if (!score) continue;
    if (POOR.test(`${i.collectionName ?? ""} ${i.trackName}`) && !POOR.test(title)) score -= 0.12;
    if (best && best.score >= score) continue;
    const year = Number(i.releaseDate?.slice(0, 4));
    const mark = versionMark(title);
    const name = guestless(i.trackName);
    const guest = /\b(?:feat|ft)\b\.?\s*([^)\]]+)/i.exec(i.trackName)?.[1] ?? /\(ft\. ([^)]+)\)/.exec(title)?.[1];
    best = {
      score,
      source: "iTunes",
      secs: i.trackTimeMillis ? i.trackTimeMillis / 1000 : undefined,
      cover: i.artworkUrl100 ? big(i.artworkUrl100, 1500) : undefined,
      thumb: i.artworkUrl100 ? big(i.artworkUrl100, 200) : undefined,
      tags: {
        title: [name, guest && `(ft. ${guest.trim()})`, mark && !plainKey(name).includes(plainKey(mark)) && mark].filter(Boolean).join(" "),
        artist: i.artistName,
        album: i.collectionName ?? "",
        albumArtist: i.collectionArtistName && i.collectionArtistName !== i.artistName ? i.collectionArtistName : undefined,
        genre: i.primaryGenreName,
        year: year > 1900 ? year : undefined,
      },
    };
  }
  return best;
}

interface MbRecording {
  title: string;
  score: number;
  length?: number;
  "first-release-date"?: string;
  "artist-credit"?: { name: string; joinphrase?: string }[];
  releases?: { id: string; title: string; status?: string; "release-group"?: { "primary-type"?: string; "secondary-types"?: string[] } }[];
}

async function musicBrainz(title: string, artist: string, secs: number): Promise<SongMatch | null> {
  if (artist === UNKNOWN) return null;
  const want = searchTitle(title);
  const q = (s: string) => s.replace(/["\\]/g, " ");
  const r = await getJson<{ recordings?: MbRecording[] }>(
    `https://musicbrainz.org/ws/2/recording/?${new URLSearchParams({ query: `recording:"${q(want)}" AND artist:"${q(artist)}"`, fmt: "json", limit: "8" })}`,
  );
  let best: SongMatch | null = null;
  for (const x of r.recordings ?? []) {
    const who = x["artist-credit"]?.map((a) => a.name + (a.joinphrase ?? "")).join("").trim() ?? "";
    const score = rate(x.title, who, want, artist, secs, x.length ? x.length / 1000 : undefined) - 0.05;
    if (score <= 0.5 || (best && best.score >= score)) continue;
    const rel =
      x.releases?.find((y) => y.status === "Official" && y["release-group"]?.["primary-type"] === "Album" && !y["release-group"]?.["secondary-types"]?.length) ??
      x.releases?.[0];
    const year = Number(x["first-release-date"]?.slice(0, 4));
    const mark = versionMark(title);
    best = {
      score,
      source: "MusicBrainz",
      secs: x.length ? x.length / 1000 : undefined,
      cover: rel ? `https://coverartarchive.org/release/${rel.id}/front-1200` : undefined,
      thumb: rel ? `https://coverartarchive.org/release/${rel.id}/front-250` : undefined,
      tags: { title: [nice(x.title), mark].filter(Boolean).join(" "), artist: who, album: rel?.title ?? "", year: year > 1900 ? year : undefined },
    };
  }
  return best;
}

/**
 * Busca la canción. Si `unsure`, prueba también con artista y título al revés.
 * Devuelve null si no aparece; lanza error solo si no hay conexión.
 */
export async function lookupSong(title: string, artist: string, secs: number, unsure = false): Promise<SongMatch | null> {
  const tries: [string, string][] = [[title, artist]];
  if (unsure && artist !== UNKNOWN) tries.push([artist, title]);
  let failed = 0;
  let calls = 0;
  let best: SongMatch | null = null;
  const attempt = async (f: Promise<SongMatch | null>) => {
    calls++;
    try {
      const m = await f;
      if (m && (!best || m.score > best.score)) best = m;
    } catch {
      failed++;
    }
  };
  for (const [t, a] of tries) {
    await attempt(itunes(t, a, secs));
    if (best && (best as SongMatch).score > 0.9) return best;
  }
  if (!best) for (const [t, a] of tries) await attempt(musicBrainz(t, a, secs));
  if (!best && failed === calls) throw new Error("network");
  return best;
}
