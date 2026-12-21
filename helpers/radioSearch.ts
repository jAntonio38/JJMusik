// Directorio público de radios (radio-browser.info): emisoras, países, estados e idiomas.
import type { Station } from "./usePlayer";
import { genreById, genresOf } from "./radioGenres";
import { cached } from "./radioCache";

interface RawStation {
  stationuuid: string;
  name?: string;
  url?: string;
  url_resolved?: string;
  favicon?: string;
  tags?: string;
  country?: string;
  countrycode?: string;
  state?: string;
  codec?: string;
  bitrate?: number;
  clickcount?: number;
  geo_lat?: number | null;
  geo_long?: number | null;
}

interface RawCount {
  name: string;
  stationcount: number;
  iso_3166_1?: string;
  iso_639?: string | null;
}

export interface Option {
  value: string;
  label: string;
  count: number;
}

export interface CountryOption extends Option {
  /** Nombre en el directorio (hace falta para pedir sus estados). */
  apiName: string;
}

export interface StationFilters {
  name?: string;
  /** Código de país: "MX". */
  cc?: string;
  state?: string;
  language?: string;
  /** Id de helpers/radioGenres. */
  genre?: string;
}

const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** Espejos del directorio; el que contesta pasa a ser el primero. */
let servers = ["de1", "fi1"];

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  const timer = window.setTimeout(stop, 20000);
  signal?.addEventListener("abort", stop);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`Respuesta ${res.status}`);
    return (await res.json()) as T;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

async function api<T>(path: string, params: Record<string, string>, signal?: AbortSignal): Promise<T> {
  const query = new URLSearchParams({ hidebroken: "true", ...params });
  let lastError: unknown = null;
  for (const server of [...servers]) {
    try {
      const data = await getJson<T>(`https://${server}.api.radio-browser.info/json/${path}?${query}`, signal);
      servers = [server, ...servers.filter((s) => s !== server)];
      return data;
    } catch (e) {
      if (signal?.aborted) throw e;
      lastError = e;
    }
  }
  throw lastError ?? new Error("Sin conexión");
}

const FREQ = /(\d{2,4}(?:[.,]\d)?)\s*(fm|am|mhz|khz)\b/i;

/**
 * Los nombres del directorio suelen traerlo todo junto: "La Mejor Monterrey - 92.5 FM -
 * XHSRO-FM - MVS Radio - Monterrey, NL". Aquí se queda el nombre y se aparta la frecuencia.
 */
export function tidyName(raw: string): { name: string; freq?: string } {
  const full = raw.replace(/\s+/g, " ").trim();
  const f = FREQ.exec(full);
  const freq = f ? `${f[1].replace(",", ".")} ${/^(am|khz)$/i.test(f[2]) ? "AM" : "FM"}` : undefined;
  const parts = full.split(/ [-–|] /).map((p) => p.trim()).filter(Boolean);
  let name = parts.length >= 3 && parts[0].length >= 3 ? parts[0] : full;
  name = name.replace(/\s*\((?:online|en vivo|live|https?:[^)]*|[\w.-]+\.\w{2,})\)\s*$/i, "").trim() || full;
  if (name.length > 60) name = `${name.slice(0, 58).trimEnd()}…`;
  return { name, freq };
}

function toStation(r: RawStation): Station | null {
  const url = (r.url_resolved || r.url)?.trim();
  const raw = r.name?.trim();
  // Solo https: la app se sirve por https y el WebView bloquea lo demás.
  if (!url || !raw || !url.startsWith("https://")) return null;
  const { name, freq } = tidyName(raw);
  const genres = genresOf(r.tags ?? "");
  const st: Station = { id: r.stationuuid, name, url };
  if (freq) st.freq = freq;
  if (r.favicon?.startsWith("https://")) st.favicon = r.favicon;
  if (genres.length) {
    st.genres = genres;
    st.tags = genres.slice(0, 2).map((g) => genreById(g)?.label).join(" · ");
  } else {
    const t = r.tags?.split(",").map((x) => x.trim()).filter(Boolean).slice(0, 2).join(" · ");
    if (t) st.tags = t;
  }
  if (r.country) st.country = r.country;
  if (r.countrycode) st.cc = r.countrycode.toUpperCase();
  if (r.state?.trim()) st.state = r.state.trim();
  if (r.codec && r.codec !== "UNKNOWN") st.codec = r.codec;
  if (r.bitrate) st.bitrate = r.bitrate;
  if (r.clickcount) st.clicks = r.clickcount;
  if (typeof r.geo_lat === "number" && typeof r.geo_long === "number" && (r.geo_lat || r.geo_long)) {
    st.lat = Math.round(r.geo_lat * 1000) / 1000;
    st.lon = Math.round(r.geo_long * 1000) / 1000;
  }
  return st;
}

function toStations(rows: RawStation[]): Station[] {
  const seen = new Set<string>();
  const out: Station[] = [];
  for (const r of rows) {
    const st = toStation(r);
    if (!st) continue;
    const key = `${st.name.toLowerCase()}|${st.freq ?? ""}|${st.state ?? ""}|${st.cc ?? ""}`;
    if (seen.has(key) || seen.has(st.url)) continue;
    seen.add(key).add(st.url);
    out.push(st);
  }
  return out;
}

const POPULAR = { order: "clickcount", reverse: "true", is_https: "true" };

export const PAGE = 50;

/** Una página de resultados. `more`: si el directorio tiene más después. */
export async function searchStations(
  f: StationFilters,
  offset = 0,
  signal?: AbortSignal,
): Promise<{ stations: Station[]; more: boolean }> {
  const p: Record<string, string> = { ...POPULAR, limit: String(PAGE), offset: String(offset) };
  if (f.name) p.name = f.name;
  if (f.cc) p.countrycode = f.cc;
  if (f.state) {
    p.state = f.state;
    p.stateExact = "true";
  }
  if (f.language) {
    p.language = f.language;
    p.languageExact = "true";
  }
  const genre = f.genre ? genreById(f.genre) : undefined;
  if (genre) p.tag = genre.tag;
  const rows = await api<RawStation[]>("stations/search", p, signal);
  return { stations: toStations(rows), more: rows.length >= PAGE };
}

/** Las emisoras más escuchadas del mundo que tienen un lugar en el mapa. */
export const loadWorld = () =>
  cached("mundo", 7 * DAY, async () =>
    toStations(await api<RawStation[]>("stations/search", { ...POPULAR, has_geo_info: "true", limit: "1200" })),
  );

/** Las de un país (con lugar en el mapa). */
export const loadCountry = (cc: string) =>
  cached(`pais-${cc}`, 7 * DAY, async () =>
    toStations(
      await api<RawStation[]>("stations/search", { ...POPULAR, countrycode: cc, has_geo_info: "true", limit: "250" }),
    ),
  );

const names = (type: "region" | "language") => {
  try {
    return new Intl.DisplayNames(["es-MX", "es"], { type, fallback: "none" });
  } catch {
    return null;
  }
};
const regionNames = names("region");
const languageNames = names("language");
const nameOf = (n: Intl.DisplayNames | null, code: string) => {
  try {
    return n?.of(code);
  } catch {
    return undefined;
  }
};
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const countryName = (cc?: string, fallback?: string) =>
  (cc && nameOf(regionNames, cc)) || fallback || "";

/** Bandera a partir del código de país. */
export const flagOf = (cc?: string) =>
  cc && /^[A-Z]{2}$/.test(cc) ? String.fromCodePoint(...[...cc].map((c) => 0x1f1a5 + c.charCodeAt(0))) : "";

export const placeOf = (s: Station) => [s.state, countryName(s.cc, s.country)].filter(Boolean).join(", ");

const byLabel = (a: Option, b: Option) => a.label.localeCompare(b.label, "es");

export const loadCountries = () =>
  cached("paises", 30 * DAY, async (): Promise<CountryOption[]> => {
    const rows = await api<RawCount[]>("countries", {});
    const best = new Map<string, CountryOption>();
    for (const r of rows) {
      const cc = r.iso_3166_1?.toUpperCase();
      if (!cc || !r.stationcount) continue;
      const prev = best.get(cc);
      if (prev && prev.count >= r.stationcount) continue;
      best.set(cc, { value: cc, label: countryName(cc, r.name), count: r.stationcount, apiName: r.name });
    }
    return [...best.values()].sort(byLabel);
  });

export const loadStates = (country: CountryOption) =>
  cached(`estados-${country.value}`, 30 * DAY, async (): Promise<Option[]> => {
    const rows = await api<RawCount[]>(`states/${encodeURIComponent(country.apiName)}/`, {});
    return rows
      .filter((r) => r.name?.trim() && r.stationcount > 0)
      .map((r) => ({ value: r.name, label: r.name.trim(), count: r.stationcount }))
      .sort(byLabel);
  });

export const loadLanguages = () =>
  cached("idiomas", 30 * DAY, async (): Promise<Option[]> => {
    const rows = await api<RawCount[]>("languages", { order: "stationcount", reverse: "true", limit: "120" });
    return rows
      .filter((r) => r.name?.trim() && r.stationcount > 0)
      .map((r) => ({
        value: r.name,
        label: capital((r.iso_639 && nameOf(languageNames, r.iso_639)) || r.name.trim()),
        count: r.stationcount,
      }));
  });

const ZONES: Record<string, string> = {
  Bogota: "CO", Lima: "PE", Santiago: "CL", Punta_Arenas: "CL", Caracas: "VE", Guayaquil: "EC", La_Paz: "BO",
  Asuncion: "PY", Montevideo: "UY", Guatemala: "GT", El_Salvador: "SV", Tegucigalpa: "HN", Managua: "NI",
  Costa_Rica: "CR", Panama: "PA", Havana: "CU", Santo_Domingo: "DO", Puerto_Rico: "PR", Sao_Paulo: "BR",
  Madrid: "ES", Canary: "ES", New_York: "US", Chicago: "US", Denver: "US", Los_Angeles: "US", Phoenix: "US",
  Buenos_Aires: "AR", Cordoba: "AR",
  Mexico_City: "MX", Monterrey: "MX", Merida: "MX", Cancun: "MX", Chihuahua: "MX", Ciudad_Juarez: "MX",
  Hermosillo: "MX", Mazatlan: "MX", Bahia_Banderas: "MX", Tijuana: "MX", Matamoros: "MX", Ojinaga: "MX",
};

/** País de la persona según la hora del teléfono (sin pedir la ubicación). */
export function homeCountry(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone.split("/").pop() ?? "";
    if (ZONES[tz]) return ZONES[tz];
    const region = new Intl.Locale(navigator.language).region;
    if (region) return region;
  } catch {
    // sin datos de zona
  }
  return "MX";
}
