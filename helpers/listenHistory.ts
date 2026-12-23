/**
 * Historial de escucha por mes, para el resumen mensual. Se guarda solo en este
 * teléfono (localStorage). Se suma el tiempo real escuchado y una reproducción
 * cuando la canción cuenta como escuchada (30 s o la mitad).
 */

export interface MonthTrack {
  plays: number;
  seconds: number;
  title: string;
  artist: string;
  album: string;
  genre?: string;
}

export interface MonthData {
  seconds: number;
  plays: number;
  tracks: Record<string, MonthTrack>;
  /** Segundos por hora del día (0-23). */
  hours: number[];
  /** Segundos por día de la semana (0 = domingo). */
  weekdays: number[];
}

interface History {
  v: 1;
  months: Record<string, MonthData>;
}

const KEY = "jjmusik-historial";
const SEEN_KEY = "jjmusik-resumen-visto";
const KEEP_MONTHS = 24;

export const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

export const previousMonthKey = (d = new Date()) => monthKey(new Date(d.getFullYear(), d.getMonth() - 1, 1));

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

export function monthName(key: string, withYear = false) {
  const [y, m] = key.split("-").map(Number);
  const name = MONTHS[(m || 1) - 1] ?? key;
  return withYear ? `${name} ${y}` : name;
}

const emptyMonth = (): MonthData => ({
  seconds: 0,
  plays: 0,
  tracks: {},
  hours: Array(24).fill(0),
  weekdays: Array(7).fill(0),
});

let data: History | null = null;
let dirty = false;

function load(): History {
  if (data) return data;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (raw && raw.v === 1 && raw.months && typeof raw.months === "object") {
      data = raw as History;
      return data;
    }
  } catch {
    // Historial dañado: se empieza de nuevo.
  }
  data = { v: 1, months: {} };
  return data;
}

export interface ListenInfo {
  title: string;
  artist: string;
  album?: string;
  genre?: string;
}

function monthFor(now: Date) {
  const h = load();
  const k = monthKey(now);
  const m = h.months[k] ?? (h.months[k] = emptyMonth());
  // Por si un dato viejo no trae los arreglos completos.
  if (!Array.isArray(m.hours) || m.hours.length !== 24) m.hours = Array(24).fill(0);
  if (!Array.isArray(m.weekdays) || m.weekdays.length !== 7) m.weekdays = Array(7).fill(0);
  return m;
}

function entryFor(m: MonthData, id: string, info: ListenInfo) {
  const e =
    m.tracks[id] ?? (m.tracks[id] = { plays: 0, seconds: 0, title: info.title, artist: info.artist, album: "" });
  e.title = info.title;
  e.artist = info.artist;
  e.album = info.album ?? "";
  if (info.genre) e.genre = info.genre;
  return e;
}

export function addListenSeconds(id: string, info: ListenInfo, secs: number, now = new Date()) {
  const m = monthFor(now);
  entryFor(m, id, info).seconds += secs;
  m.seconds += secs;
  m.hours[now.getHours()] += secs;
  m.weekdays[now.getDay()] += secs;
  dirty = true;
}

export function addListenPlay(id: string, info: ListenInfo, now = new Date()) {
  const m = monthFor(now);
  entryFor(m, id, info).plays += 1;
  m.plays += 1;
  dirty = true;
}

export function saveHistory() {
  if (!dirty || !data) return;
  dirty = false;
  const keys = Object.keys(data.months).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - KEEP_MONTHS))) delete data.months[k];
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // Sin espacio: se intenta de nuevo en el siguiente guardado.
    dirty = true;
  }
}

/** Meses con algo escuchado, del más reciente al más antiguo. */
export function historyMonths(): string[] {
  const h = load();
  return Object.keys(h.months)
    .filter((k) => (h.months[k]?.seconds ?? 0) >= 1)
    .sort()
    .reverse();
}

export function getMonth(key: string): MonthData | null {
  return load().months[key] ?? null;
}

/** Al editar las etiquetas, el resumen del mes también usa el nombre nuevo. */
export function renameInHistory(id: string, info: ListenInfo) {
  for (const m of Object.values(load().months)) {
    const e = m.tracks[id];
    if (!e) continue;
    e.title = info.title;
    e.artist = info.artist;
    e.album = info.album ?? "";
    if (info.genre) e.genre = info.genre;
    dirty = true;
  }
}

/** Historial completo, para la copia de seguridad. */
export const exportHistory = (): Record<string, MonthData> => structuredClone(load().months);

/**
 * Suma un historial guardado sin contar dos veces lo que ya está: por canción se queda el
 * número mayor. `idOf` traduce los ids de la copia a los de este teléfono.
 */
export function mergeHistory(months: Record<string, MonthData>, idOf: (id: string) => string) {
  const h = load();
  for (const [k, from] of Object.entries(months)) {
    if (!/^\d{4}-\d{2}$/.test(k) || !from || typeof from !== "object" || !from.tracks) continue;
    const to = h.months[k] ?? (h.months[k] = emptyMonth());
    for (const [id, t] of Object.entries(from.tracks)) {
      const key = idOf(id);
      const cur = to.tracks[key];
      if (cur) {
        cur.plays = Math.max(cur.plays, Number(t.plays) || 0);
        cur.seconds = Math.max(cur.seconds, Number(t.seconds) || 0);
      } else {
        to.tracks[key] = {
          plays: Number(t.plays) || 0,
          seconds: Number(t.seconds) || 0,
          title: String(t.title ?? ""),
          artist: String(t.artist ?? ""),
          album: String(t.album ?? ""),
          ...(t.genre ? { genre: String(t.genre) } : {}),
        };
      }
    }
    to.seconds = Math.max(to.seconds, Number(from.seconds) || 0);
    to.plays = Math.max(to.plays, Number(from.plays) || 0);
    const top = (a: number[], b: unknown, n: number) =>
      Array.from({ length: n }, (_, i) => Math.max(Number(a?.[i]) || 0, Number((b as number[] | undefined)?.[i]) || 0));
    to.hours = top(to.hours, from.hours, 24);
    to.weekdays = top(to.weekdays, from.weekdays, 7);
  }
  dirty = true;
  saveHistory();
}

export function clearHistory() {
  data = { v: 1, months: {} };
  dirty = true;
  saveHistory();
}

/**
 * Mes que conviene mostrar solo al abrir la app: el mes pasado, una sola vez,
 * si se escuchó algo en él.
 */
export function summaryToAnnounce(now = new Date()): string | null {
  const prev = previousMonthKey(now);
  let seen = "";
  try {
    seen = localStorage.getItem(SEEN_KEY) ?? "";
  } catch {
    return null;
  }
  if (seen >= prev) return null;
  const m = getMonth(prev);
  if (!m || m.plays < 1) return null;
  return prev;
}

export function markSummarySeen(key: string) {
  try {
    const seen = localStorage.getItem(SEEN_KEY) ?? "";
    if (key > seen) localStorage.setItem(SEEN_KEY, key);
  } catch {
    // Sin consecuencias: solo se volvería a mostrar.
  }
}

export interface MonthSummary {
  key: string;
  minutes: number;
  plays: number;
  distinct: number;
  topTracks: (MonthTrack & { id: string })[];
  topArtists: { name: string; seconds: number; plays: number }[];
  topGenres: { name: string; seconds: number }[];
  /** Hora del día con más escucha, o null. */
  topHour: number | null;
  /** Día de la semana con más escucha (0 = domingo), o null. */
  topWeekday: number | null;
}

const UNKNOWN_ARTIST = /^(|desconocido|artista desconocido|unknown( artist)?|<unknown>)$/i;

export function summarize(key: string): MonthSummary | null {
  const m = getMonth(key);
  if (!m) return null;
  const list = Object.entries(m.tracks).map(([id, t]) => ({ id, ...t }));
  const score = (t: MonthTrack) => t.plays * 1e6 + t.seconds;
  const topTracks = list.filter((t) => t.seconds >= 1).sort((a, b) => score(b) - score(a)).slice(0, 5);

  const artists = new Map<string, { name: string; seconds: number; plays: number }>();
  const genres = new Map<string, { name: string; seconds: number }>();
  for (const t of list) {
    const a = t.artist.trim();
    if (a && !UNKNOWN_ARTIST.test(a)) {
      const k = a.toLocaleLowerCase("es");
      const e = artists.get(k) ?? { name: a, seconds: 0, plays: 0 };
      e.seconds += t.seconds;
      e.plays += t.plays;
      artists.set(k, e);
    }
    // Un archivo puede traer varios géneros: «Rock; Pop».
    for (const g of (t.genre ?? "").split(/[;/,]/).map((x) => x.trim()).filter(Boolean)) {
      const k = g.toLocaleLowerCase("es");
      const e = genres.get(k) ?? { name: g, seconds: 0 };
      e.seconds += t.seconds;
      genres.set(k, e);
    }
  }
  const maxIdx = (arr: number[]) => {
    let best = -1;
    let bestV = 0;
    arr.forEach((v, i) => {
      if (v > bestV) {
        bestV = v;
        best = i;
      }
    });
    return best >= 0 ? best : null;
  };
  return {
    key,
    minutes: Math.round(m.seconds / 60),
    plays: m.plays,
    distinct: list.filter((t) => t.seconds >= 1).length,
    topTracks,
    topArtists: [...artists.values()].sort((a, b) => b.seconds - a.seconds).slice(0, 5),
    topGenres: [...genres.values()].sort((a, b) => b.seconds - a.seconds).slice(0, 3),
    topHour: maxIdx(m.hours),
    topWeekday: maxIdx(m.weekdays),
  };
}
