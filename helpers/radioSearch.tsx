import type { Station } from "./usePlayer";

interface RawStation {
  stationuuid: string;
  name: string;
  url_resolved?: string;
  favicon?: string;
  tags?: string;
  country?: string;
}

// Public mirrors of the free radio-browser.info directory.
const SERVERS = ["de1", "nl1", "at1", "fi1"];

export interface StationQuery {
  name?: string;
  tag?: string;
  language?: string;
}

/** Searches internet radio stations. Only https streams (the app is served over https). */
export async function searchStations(q: StationQuery): Promise<Station[]> {
  const params = new URLSearchParams({
    limit: "60",
    hidebroken: "true",
    order: "clickcount",
    reverse: "true",
  });
  if (q.name) params.set("name", q.name);
  if (q.tag) params.set("tag", q.tag);
  if (q.language) params.set("language", q.language);
  let lastError: unknown = null;
  for (const server of SERVERS) {
    try {
      const res = await fetch(`https://${server}.api.radio-browser.info/json/stations/search?${params}`);
      if (!res.ok) continue;
      const rows = (await res.json()) as RawStation[];
      const seen = new Set<string>();
      const out: Station[] = [];
      for (const r of rows) {
        const url = r.url_resolved?.trim();
        const name = r.name?.trim();
        if (!url || !name || !url.startsWith("https://")) continue;
        const key = name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({
          id: r.stationuuid,
          name,
          url,
          favicon: r.favicon?.startsWith("https://") ? r.favicon : undefined,
          tags: r.tags
            ?.split(",")
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 3)
            .join(" · "),
          country: r.country || undefined,
        });
        if (out.length >= 30) break;
      }
      return out;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error("Sin conexión");
}