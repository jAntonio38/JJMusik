export type InfoKind = "song" | "album" | "artist";

export interface InfoResult {
  title: string;
  subtitle?: string;
  image?: string;
  tags: string[];
  extract?: string;
  wikiUrl?: string;
  storeUrl?: string;
  albums?: { name: string; year?: string; image?: string }[];
}

interface WikiHit {
  title: string;
  description?: string;
  extract?: string;
  fullurl?: string;
  thumbnail?: { source: string };
  index: number;
}

interface ItunesItem {
  wrapperType?: string;
  artistId?: number;
  artistName?: string;
  artistLinkUrl?: string;
  collectionName?: string;
  trackName?: string;
  primaryGenreName?: string;
  releaseDate?: string;
  trackCount?: number;
  trackTimeMillis?: number;
  artworkUrl100?: string;
  trackViewUrl?: string;
  collectionViewUrl?: string;
}

const MATCHERS: Record<InfoKind, RegExp> = {
  artist:
    /cantante|músic|music|singer|banda|band|grupo|rapero|rapper|compositor|composer|\bDJ\b|productor|producer|dúo|duo|trío|trio|cantautor|vocalist|orquesta|orchestra/i,
  song: /canci[oó]n|song|sencillo|single/i,
  album: /álbum|album|\bEP\b|disco|mixtape/i,
};

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const looseEqual = (a: string, b: string) => {
  const x = norm(a);
  const y = norm(b);
  return !!x && !!y && (x === y || x.includes(y) || y.includes(x));
};

async function wikiSearch(
  query: string,
  lang: "es" | "en",
  kind: InfoKind,
  mustMention?: string,
): Promise<WikiHit | null> {
  const p = new URLSearchParams({
    action: "query",
    format: "json",
    origin: "*",
    generator: "search",
    gsrsearch: query,
    gsrlimit: "6",
    prop: "extracts|pageimages|description|info",
    exintro: "1",
    explaintext: "1",
    exsentences: "6",
    piprop: "thumbnail",
    pithumbsize: "500",
    inprop: "url",
  });
  const res = await fetch(`https://${lang}.wikipedia.org/w/api.php?${p}`);
  if (!res.ok) throw new Error("wiki");
  const data = (await res.json()) as { query?: { pages?: Record<string, WikiHit> } };
  const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => a.index - b.index);
  return (
    pages.find((pg) => {
      if (!pg.extract || pg.extract.length < 40) return false;
      if (!MATCHERS[kind].test(pg.description ?? "")) return false;
      if (kind !== "artist" && mustMention) {
        return norm(`${pg.title} ${pg.extract}`).includes(norm(mustMention));
      }
      return true;
    }) ?? null
  );
}

async function wiki(kind: InfoKind, query: string, artist?: string) {
  for (const lang of ["es", "en"] as const) {
    try {
      const hit = await wikiSearch(query, lang, kind, artist);
      if (hit) return hit;
    } catch {
      // Try the next language.
    }
  }
  return null;
}

async function itunes(params: Record<string, string>): Promise<ItunesItem[]> {
  const res = await fetch(`https://itunes.apple.com/search?${new URLSearchParams(params)}`);
  if (!res.ok) throw new Error("itunes");
  return ((await res.json()) as { results: ItunesItem[] }).results;
}

const art = (url?: string) => url?.replace(/\d+x\d+bb/, "600x600bb");
const year = (d?: string) => (d ? d.slice(0, 4) : undefined);
const clock = (ms?: number) =>
  ms ? `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}` : undefined;

/** Looks up a song, album or artist on Wikipedia and Apple's iTunes Search. Null when nothing matches. */
export async function fetchInfo(
  kind: InfoKind,
  q: { title: string; artist: string; album: string },
): Promise<InfoResult | null> {
  const hasArtist = !!q.artist && q.artist !== "Artista desconocido";
  const artist = hasArtist ? q.artist : "";

  if (kind === "artist") {
    if (!hasArtist) return null;
    const [wikiRes, storeRes] = await Promise.allSettled([
      wiki("artist", artist),
      itunes({ term: artist, media: "music", entity: "musicArtist", limit: "5" }),
    ]);
    const hit = wikiRes.status === "fulfilled" ? wikiRes.value : null;
    const items = storeRes.status === "fulfilled" ? storeRes.value : [];
    const found = items.find((i) => i.artistName && looseEqual(i.artistName, artist));
    if (wikiRes.status === "rejected" && storeRes.status === "rejected") throw new Error("network");

    let albums: InfoResult["albums"];
    if (found?.artistId) {
      try {
        const res = await fetch(
          `https://itunes.apple.com/lookup?id=${found.artistId}&entity=album&limit=14`,
        );
        const rows = ((await res.json()) as { results: ItunesItem[] }).results.filter(
          (r) => r.wrapperType === "collection",
        );
        albums = rows.map((r) => ({
          name: r.collectionName ?? "",
          year: year(r.releaseDate),
          image: art(r.artworkUrl100),
        }));
      } catch {
        albums = undefined;
      }
    }
    if (!hit && !found) return null;
    return {
      title: hit?.title ?? found?.artistName ?? artist,
      subtitle: hit?.description,
      image: hit?.thumbnail?.source ?? albums?.[0]?.image,
      tags: [found?.primaryGenreName].filter((t): t is string => !!t),
      extract: hit?.extract,
      wikiUrl: hit?.fullurl,
      storeUrl: found?.artistLinkUrl,
      albums: albums?.length ? albums : undefined,
    };
  }

  if (kind === "album") {
    if (!q.album) return null;
    const [wikiRes, storeRes] = await Promise.allSettled([
      wiki("album", `${q.album} ${artist}`.trim(), artist || undefined),
      itunes({ term: `${artist} ${q.album}`.trim(), media: "music", entity: "album", limit: "6" }),
    ]);
    if (wikiRes.status === "rejected" && storeRes.status === "rejected") throw new Error("network");
    const hit = wikiRes.status === "fulfilled" ? wikiRes.value : null;
    const items = storeRes.status === "fulfilled" ? storeRes.value : [];
    const found = items.find(
      (i) =>
        i.collectionName &&
        looseEqual(i.collectionName, q.album) &&
        (!artist || (i.artistName && looseEqual(i.artistName, artist))),
    );
    if (!hit && !found) return null;
    return {
      title: found?.collectionName ?? q.album,
      subtitle: found?.artistName ?? artist,
      image: art(found?.artworkUrl100) ?? hit?.thumbnail?.source,
      tags: [
        found?.primaryGenreName,
        year(found?.releaseDate),
        found?.trackCount ? `${found.trackCount} canciones` : undefined,
      ].filter((t): t is string => !!t),
      extract: hit?.extract,
      wikiUrl: hit?.fullurl,
      storeUrl: found?.collectionViewUrl,
    };
  }

  const [wikiRes, storeRes] = await Promise.allSettled([
    wiki("song", `${q.title} ${artist}`.trim(), artist || undefined),
    itunes({ term: `${artist} ${q.title}`.trim(), media: "music", entity: "song", limit: "8" }),
  ]);
  if (wikiRes.status === "rejected" && storeRes.status === "rejected") throw new Error("network");
  const hit = wikiRes.status === "fulfilled" ? wikiRes.value : null;
  const items = storeRes.status === "fulfilled" ? storeRes.value : [];
  const found = items.find(
    (i) =>
      i.trackName &&
      looseEqual(i.trackName, q.title) &&
      (!artist || (i.artistName && looseEqual(i.artistName, artist))),
  );
  if (!hit && !found) return null;
  return {
    title: found?.trackName ?? q.title,
    subtitle: [found?.artistName ?? artist, found?.collectionName ?? q.album]
      .filter(Boolean)
      .join(" · "),
    image: art(found?.artworkUrl100) ?? hit?.thumbnail?.source,
    tags: [found?.primaryGenreName, year(found?.releaseDate), clock(found?.trackTimeMillis)].filter(
      (t): t is string => !!t,
    ),
    extract: hit?.extract,
    wikiUrl: hit?.fullurl,
    storeUrl: found?.trackViewUrl,
  };
}