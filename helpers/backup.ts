// Copia de seguridad: listas, favoritas, puntuaciones, emisoras, etiquetas editadas, historial y
// ajustes en un solo archivo. No incluye la música. Al restaurar se SUMA a lo que ya hay.
import { exportHistory, mergeHistory, type MonthData } from "./listenHistory";
import { getProfile } from "./profile";
import { readRecent } from "./radioRecent";
import { allEdits, readTags, type Tags } from "./tagEdits";
import { allTrims, cleanTrim, type Trim } from "./trims";
import type { ListenStats, Playlist, Station, Track, TrackStat } from "./usePlayer";

export interface BackupSong {
  file: string;
  title: string;
  artist: string;
  duration: number;
}

export interface Backup {
  app: "JJMusik";
  v: 1;
  date: number;
  /** De qué canción es cada id: en otro teléfono los ids cambian. */
  songs: Record<string, BackupSong>;
  favorites: string[];
  playlists: Playlist[];
  ratings: Record<string, number>;
  tags: Record<string, Tags>;
  /** Partes que se saltan al reproducir. */
  trims: Record<string, Trim>;
  stats: ListenStats;
  history: Record<string, MonthData>;
  stations: Station[];
  recentStations: Station[];
  name: string;
  settings: Record<string, string>;
}

/** Ajustes que viajan en la copia. El correo del traductor y la sincronía Bluetooth no. */
const SETTINGS = [
  "reproductor-settings",
  "reproductor-theme",
  "reproductor-design",
  "reproductor-viz",
  "jjmusik-viz-estilos",
  "reproductor-lang",
  "jjmusik-orden",
  "jjmusik-eq-apagado",
  "jjmusik-mejora",
  "jjmusik-efectos",
];

export const PENDING_KEY = "jjmusik-respaldo-pendiente";
const PENDING_DAYS = 90;

interface Source {
  tracks: Track[];
  favorites: string[];
  playlists: Playlist[];
  ratings: Record<string, number>;
  stats: ListenStats;
  savedStations: Station[];
}

/** Lo que dice el archivo (no lo editado): así se reconoce la canción en otro teléfono. */
const describe = (t: Track): BackupSong => ({
  file: t.file.name,
  title: (t.original ?? t.meta).title,
  artist: (t.original ?? t.meta).artist,
  duration: Math.round(t.meta.duration * 10) / 10,
});

export function buildBackup(p: Source): Backup {
  const settings: Record<string, string> = {};
  for (const k of SETTINGS) {
    const v = localStorage.getItem(k);
    if (v !== null) settings[k] = v;
  }
  const tags = allEdits();
  const trims = allTrims();
  const used = new Set([
    ...p.favorites,
    ...p.playlists.flatMap((l) => l.trackIds),
    ...Object.keys(p.ratings),
    ...Object.keys(tags),
    ...Object.keys(trims),
    ...Object.keys(p.stats.tracks),
  ]);
  const songs: Record<string, BackupSong> = {};
  for (const t of p.tracks) if (used.has(t.id)) songs[t.id] = describe(t);
  return {
    app: "JJMusik",
    v: 1,
    date: Date.now(),
    songs,
    favorites: p.favorites,
    playlists: p.playlists,
    ratings: p.ratings,
    tags,
    trims,
    stats: p.stats,
    history: exportHistory(),
    stations: p.savedStations,
    recentStations: readRecent(),
    name: getProfile()?.name ?? "",
    settings,
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Lee y revisa el archivo: cualquier cosa rara se descarta. Lanza error si no es una copia. */
export function parseBackup(text: string): Backup {
  const o: unknown = JSON.parse(text);
  if (!isObj(o) || o.app !== "JJMusik" || !isObj(o.songs)) throw new Error("no es una copia");
  if (Number(o.v) > 1) throw new Error("nueva");
  const songs: Backup["songs"] = {};
  for (const [id, s] of Object.entries(o.songs)) {
    if (isObj(s)) songs[id] = { file: String(s.file ?? ""), title: String(s.title ?? ""), artist: String(s.artist ?? ""), duration: Number(s.duration) || 0 };
  }
  const tags: Backup["tags"] = {};
  if (isObj(o.tags)) for (const [id, t] of Object.entries(o.tags)) {
    const ok = readTags(t);
    if (ok) tags[id] = ok;
  }
  const trims: Backup["trims"] = {};
  if (isObj(o.trims)) for (const [id, t] of Object.entries(o.trims)) {
    const ok = cleanTrim(t);
    if (ok) trims[id] = ok;
  }
  const ratings: Backup["ratings"] = {};
  if (isObj(o.ratings)) for (const [id, n] of Object.entries(o.ratings)) {
    const v = Math.round(Number(n));
    if (v >= 1 && v <= 5) ratings[id] = v;
  }
  const stats: ListenStats = { since: Date.now(), tracks: {}, days: {} };
  if (isObj(o.stats)) {
    stats.since = Number(o.stats.since) || stats.since;
    if (isObj(o.stats.tracks)) for (const [id, t] of Object.entries(o.stats.tracks)) {
      if (!isObj(t)) continue;
      stats.tracks[id] = {
        plays: Number(t.plays) || 0,
        seconds: Number(t.seconds) || 0,
        last: Number(t.last) || 0,
        title: String(t.title ?? ""),
        artist: String(t.artist ?? ""),
        album: String(t.album ?? ""),
      };
    }
    if (isObj(o.stats.days)) for (const [k, n] of Object.entries(o.stats.days)) if (/^\d{4}-\d\d-\d\d$/.test(k)) stats.days[k] = Number(n) || 0;
  }
  const stations = (v: unknown) =>
    (Array.isArray(v) ? v : []).filter(
      (s): s is Station => isObj(s) && typeof s.id === "string" && typeof s.name === "string" && typeof s.url === "string" && /^https?:\/\//.test(s.url),
    );
  const settings: Record<string, string> = {};
  if (isObj(o.settings)) for (const k of SETTINGS) if (typeof o.settings[k] === "string") settings[k] = o.settings[k];
  return {
    app: "JJMusik",
    v: 1,
    date: Number(o.date) || 0,
    songs,
    favorites: strings(o.favorites),
    playlists: (Array.isArray(o.playlists) ? o.playlists : [])
      .filter(isObj)
      .filter((l) => typeof l.id === "string" && typeof l.name === "string")
      .map((l) => ({ id: String(l.id), name: String(l.name), trackIds: strings(l.trackIds) })),
    ratings,
    tags,
    trims,
    stats,
    history: isObj(o.history) ? (o.history as Record<string, MonthData>) : {},
    stations: stations(o.stations),
    recentStations: stations(o.recentStations),
    name: typeof o.name === "string" ? o.name : "",
    settings,
  };
}

const key = (s: string) => s.normalize("NFC").toLowerCase().trim();

/** Busca en la biblioteca la canción de cada id de la copia (por id, por archivo o por título). */
export function matchSongs(songs: Record<string, BackupSong>, ids: Iterable<string>, tracks: Track[]): Map<string, string> {
  const have = new Set(tracks.map((t) => t.id));
  const byFile = new Map<string, Track[]>();
  const byName = new Map<string, Track[]>();
  const add = (m: Map<string, Track[]>, k: string, t: Track) => void (m.get(k)?.push(t) ?? m.set(k, [t]));
  for (const t of tracks) {
    const d = describe(t);
    add(byFile, key(d.file), t);
    add(byName, `${key(d.title)}|${key(d.artist)}`, t);
  }
  const near = (list: Track[] | undefined, secs: number) =>
    list?.find((t) => !secs || !t.meta.duration || Math.abs(t.meta.duration - secs) <= 2.5);
  const out = new Map<string, string>();
  for (const id of ids) {
    if (have.has(id)) {
      out.set(id, id);
      continue;
    }
    const s = songs[id];
    if (!s) continue;
    const t = near(byFile.get(key(s.file)), s.duration) ?? near(byName.get(`${key(s.title)}|${key(s.artist)}`), s.duration);
    if (t) out.set(id, t.id);
  }
  return out;
}

/** Parte de la copia que espera a que se añadan sus canciones (p. ej. en un teléfono nuevo). */
export interface Pending {
  date: number;
  songs: Backup["songs"];
  favorites: string[];
  playlists: Playlist[];
  ratings: Backup["ratings"];
  tags: Backup["tags"];
  /** Falta en lo que quedó pendiente desde una versión anterior. */
  trims?: Backup["trims"];
  plays: Record<string, TrackStat>;
  /** Ids de la copia ya colocados. */
  done: string[];
  /** Listas ya creadas (si después se borran, no reaparecen). */
  made: string[];
}

export const toPending = (b: Backup): Pending => ({
  date: Date.now(),
  songs: b.songs,
  favorites: b.favorites,
  playlists: b.playlists,
  ratings: b.ratings,
  tags: b.tags,
  trims: b.trims,
  plays: b.stats.tracks,
  done: [],
  made: [],
});

const idsOf = (p: Pending) =>
  new Set([...p.favorites, ...p.playlists.flatMap((l) => l.trackIds), ...Object.keys(p.ratings), ...Object.keys(p.tags), ...Object.keys(p.trims ?? {}), ...Object.keys(p.plays)]);

export interface Placed {
  favorites: string[];
  playlists: Playlist[];
  ratings: Record<string, number>;
  tags: [string, Tags][];
  trims: [string, Trim][];
  plays: [string, TrackStat][];
  pending: Pending | null;
  /** Canciones reconocidas en total y las que faltan. */
  found: number;
  missing: number;
  fresh: number;
}

/** Coloca lo que ya se puede y deja pendiente lo demás. Nunca quita ni pisa lo que ya hay. */
export function place(
  p: Pending,
  tracks: Track[],
  now: { favorites: string[]; playlists: Playlist[]; ratings: Record<string, number> },
): Placed {
  const all = [...idsOf(p)].filter((id) => p.songs[id] || tracks.some((t) => t.id === id));
  const map = matchSongs(p.songs, all, tracks);
  const done = new Set(p.done);
  const fresh = new Map([...map].filter(([id]) => !done.has(id)));

  const favorites = [...now.favorites];
  for (const id of p.favorites) {
    const t = fresh.get(id);
    if (t && !favorites.includes(t)) favorites.push(t);
  }
  const ratings = { ...now.ratings };
  for (const [id, n] of Object.entries(p.ratings)) {
    const t = fresh.get(id);
    if (t && !ratings[t]) ratings[t] = n;
  }
  const playlists = now.playlists.map((l) => ({ ...l }));
  const made = new Set(p.made);
  for (const l of p.playlists) {
    let mine = playlists.find((x) => x.id === l.id) ?? playlists.find((x) => key(x.name) === key(l.name));
    if (!mine) {
      if (made.has(l.id)) continue;
      mine = { id: l.id, name: l.name, trackIds: [] };
      playlists.push(mine);
    }
    made.add(l.id);
    const here = new Set(mine.trackIds);
    let grew = false;
    for (const id of l.trackIds) {
      const t = fresh.get(id);
      if (t && !here.has(t)) {
        here.add(t);
        grew = true;
      }
    }
    if (!grew) continue;
    // En el orden de la copia, y detrás lo que ya hubiera en la lista.
    const order = l.trackIds.map((id) => map.get(id)).filter((t): t is string => !!t && here.has(t));
    mine.trackIds = [...new Set([...order, ...mine.trackIds])];
  }
  const tags = Object.entries(p.tags).flatMap(([id, t]): [string, Tags][] => (fresh.has(id) ? [[fresh.get(id)!, t]] : []));
  const trims = Object.entries(p.trims ?? {}).flatMap(([id, t]): [string, Trim][] => (fresh.has(id) ? [[fresh.get(id)!, t]] : []));
  const plays = Object.entries(p.plays).flatMap(([id, t]): [string, TrackStat][] => (fresh.has(id) ? [[fresh.get(id)!, t]] : []));
  const missing = all.length - map.size;
  return {
    favorites,
    playlists,
    ratings,
    tags,
    trims,
    plays,
    found: map.size,
    missing,
    fresh: fresh.size,
    pending: missing ? { ...p, done: [...map.keys()], made: [...made] } : null,
  };
}

export function readPending(): Pending | null {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING_KEY) ?? "null") as Pending | null;
    if (!p?.songs || Date.now() - p.date > PENDING_DAYS * 86400_000) return null;
    return p;
  } catch {
    return null;
  }
}

export function savePending(p: Pending | null) {
  try {
    if (p) localStorage.setItem(PENDING_KEY, JSON.stringify(p));
    else localStorage.removeItem(PENDING_KEY);
  } catch {
    // Sin espacio: lo que falte no se colocará solo más adelante.
  }
}

export const restoreHistory = (b: Backup, map: Map<string, string>) => mergeHistory(b.history, (id) => map.get(id) ?? id);

export function restoreSettings(b: Backup) {
  for (const [k, v] of Object.entries(b.settings)) {
    try {
      localStorage.setItem(k, v);
    } catch {
      // Sin espacio.
    }
  }
}
