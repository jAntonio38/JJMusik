// Portadas en alta calidad: busca la portada del álbum en línea (iTunes y MusicBrainz / Cover Art
// Archive), la guarda en el teléfono y la usa en todas las canciones del mismo álbum.
// Si no aparece en línea, puede hacer una mejora sencilla aquí mismo (más grande y más nítida).
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import type { TrackMeta } from "./readTrackMeta";

/* ---------- Clave del álbum ---------- */

const norm = (s = "") =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Mismo álbum = misma clave (sin álbum, la canción sola). */
export const albumKey = (m: TrackMeta) =>
  m.album ? `a:${norm(m.albumArtist || m.artist)}|${norm(m.album)}` : `t:${norm(m.artist)}|${norm(m.title)}`;

/** Por debajo de este tamaño (en píxeles) la portada se ve borrosa en pantallas grandes. */
export const HD_MIN = 1000;

/* ---------- Guardado en el teléfono (IndexedDB, base aparte de la de las canciones) ---------- */

interface Saved {
  key: string;
  blob: Blob;
  source: string;
}

const DB = "jjmusik-portadas";
const STORE = "hd";
const urls = new Map<string, string>();

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(STORE, mode);
    const req = work(t.objectStore(STORE));
    t.oncomplete = () => { d.close(); resolve(req ? req.result : undefined); };
    t.onerror = () => { d.close(); reject(t.error); };
    t.onabort = () => { d.close(); reject(t.error); };
  });
}

/** Carga las portadas mejoradas guardadas (se llama una vez al abrir la app). */
export async function loadHdCovers(): Promise<void> {
  const rows = (await tx<Saved[]>("readonly", (s) => s.getAll())) ?? [];
  for (const r of rows) if (!urls.has(r.key)) urls.set(r.key, URL.createObjectURL(r.blob));
}

/** Dirección de la portada mejorada del álbum de esta canción, si la hay. */
export const hdCoverUrl = (m: TrackMeta) => urls.get(albumKey(m));

export async function saveHdCover(key: string, blob: Blob, source: string): Promise<void> {
  await tx("readwrite", (s) => { s.put({ key, blob, source } satisfies Saved); });
  const old = urls.get(key);
  urls.set(key, URL.createObjectURL(blob));
  if (old) URL.revokeObjectURL(old);
}

/** Al cambiar el álbum de una canción, su portada mejorada la acompaña. */
export async function carryHdCover(from: string, to: string): Promise<void> {
  const url = urls.get(from);
  if (!url || from === to || urls.has(to)) return;
  await saveHdCover(to, await (await fetch(url)).blob(), "copia");
}

export async function removeHdCover(key: string): Promise<void> {
  await tx("readwrite", (s) => { s.delete(key); });
  const old = urls.get(key);
  urls.delete(key);
  if (old) URL.revokeObjectURL(old);
}

/* ---------- Abrir la ventana de mejorar portada desde cualquier parte ---------- */

const requestListeners = new Set<(trackId: string) => void>();
export function onCoverRequest(f: (trackId: string) => void): () => void {
  requestListeners.add(f);
  return () => requestListeners.delete(f);
}
export const requestCoverHd = (trackId: string) => requestListeners.forEach((f) => f(trackId));

/* ---------- Red (en Android, por el lado nativo: sin problemas de CORS) ---------- */

const native = Capacitor.isNativePlatform();
const UA = "JJMusik/1.0 (reproductor de musica)";

export async function getJson<T>(url: string): Promise<T> {
  if (native) {
    const r = await CapacitorHttp.get({ url, headers: { Accept: "application/json", "User-Agent": UA }, connectTimeout: 12000, readTimeout: 12000 });
    if (r.status < 200 || r.status >= 300) throw new Error(`http ${r.status}`);
    return (typeof r.data === "string" ? JSON.parse(r.data) : r.data) as T;
  }
  const r = await fetch(url, { headers: { Accept: "application/json" } });
  if (!r.ok) throw new Error(`http ${r.status}`);
  return (await r.json()) as T;
}

/** Descarga una imagen como Blob. */
export async function downloadImage(url: string): Promise<Blob> {
  if (native) {
    const r = await CapacitorHttp.get({ url, responseType: "blob", headers: { "User-Agent": UA }, connectTimeout: 15000, readTimeout: 20000 });
    if (r.status < 200 || r.status >= 300) throw new Error(`http ${r.status}`);
    const type = (r.headers["Content-Type"] ?? r.headers["content-type"] ?? "image/jpeg").split(";")[0];
    const bin = atob(String(r.data));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type });
  }
  const r = await fetch(url);
  if (!r.ok) throw new Error(`http ${r.status}`);
  return r.blob();
}

/* ---------- Buscar portadas ---------- */

export interface CoverCandidate {
  id: string;
  /** Imagen grande (la que se guarda). */
  url: string;
  /** Miniatura para elegir. */
  thumb: string;
  title: string;
  artist: string;
  source: "iTunes" | "MusicBrainz" | "Teléfono";
  /** Lado en píxeles, si se sabe (iTunes da el original si es más chico que lo pedido). */
  size?: number;
  /** Solo para la mejora hecha en el teléfono. */
  blob?: Blob;
}

/** Quita lo que suele variar entre ediciones: "(Deluxe Edition)", "[Remastered]", "- Single"… */
const core = (s: string) =>
  norm(s)
    .replace(/[([].*?[)\]]/g, " ")
    .replace(/ - (single|ep)$/, "")
    .replace(/[^a-z0-9ñ ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Parecido entre 0 y 1 por palabras en común. */
export function similar(a: string, b: string): number {
  const A = new Set(core(a).split(" ").filter(Boolean));
  const B = new Set(core(b).split(" ").filter(Boolean));
  if (!A.size || !B.size) return 0;
  let both = 0;
  A.forEach((w) => { if (B.has(w)) both++; });
  return both / Math.max(A.size, B.size);
}

interface ItunesItem {
  collectionId?: number;
  trackName?: string;
  collectionName?: string;
  artistName?: string;
  artworkUrl100?: string;
}

const big = (u: string, px: number) => u.replace(/\/\d+x\d+(bb)?(-\d+)?\.(jpg|png|webp)$/, `/${px}x${px}bb.jpg`);

async function fromItunes(m: TrackMeta, artist: string): Promise<CoverCandidate[]> {
  const out: CoverCandidate[] = [];
  const add = (items: ItunesItem[], wantAlbum: boolean) => {
    for (const i of items) {
      if (!i.artworkUrl100 || !i.collectionName) continue;
      const sa = artist ? similar(i.artistName ?? "", artist) : 0.5;
      // Por álbum: el nombre del disco debe parecerse. Por canción: la canción debe ser esta.
      const sb = wantAlbum ? similar(i.collectionName, m.album) : similar(i.trackName ?? "", m.title);
      if (sa < 0.5 || sb < 0.5) continue;
      out.push({
        id: `it-${i.collectionId ?? i.collectionName}`,
        url: big(i.artworkUrl100, 1500),
        thumb: big(i.artworkUrl100, 300),
        title: i.collectionName,
        artist: i.artistName ?? "",
        source: "iTunes",
      });
    }
  };
  const search = (term: string, entity: string) =>
    getJson<{ results: ItunesItem[] }>(
      `https://itunes.apple.com/search?${new URLSearchParams({ term, media: "music", entity, limit: "12" })}`,
    ).then((r) => r.results ?? []);

  if (m.album) add(await search(`${artist} ${core(m.album)}`.trim(), "album"), true);
  if (out.length === 0 && m.title) add(await search(`${artist} ${m.title}`.trim(), "song"), false);
  return out;
}

interface MbRelease { id: string; title: string; score: number; "artist-credit"?: { name: string }[] }

async function fromMusicBrainz(m: TrackMeta, artist: string): Promise<CoverCandidate[]> {
  if (!m.album) return [];
  const q = `release:"${core(m.album)}"${artist ? ` AND artist:"${artist.replace(/"/g, "")}"` : ""}`;
  const r = await getJson<{ releases?: MbRelease[] }>(
    `https://musicbrainz.org/ws/2/release/?${new URLSearchParams({ query: q, fmt: "json", limit: "6" })}`,
  );
  return (r.releases ?? [])
    .filter((x) => x.score >= 85 && similar(x.title, m.album) >= 0.5)
    .slice(0, 4)
    .map((x) => ({
      id: `mb-${x.id}`,
      url: `https://coverartarchive.org/release/${x.id}/front-1200`,
      thumb: `https://coverartarchive.org/release/${x.id}/front-250`,
      title: x.title,
      artist: x["artist-credit"]?.map((a) => a.name).join(", ") ?? "",
      source: "MusicBrainz" as const,
    }));
}

/** Busca la portada en iTunes y MusicBrainz. Lanza error solo si las dos búsquedas fallan (sin internet). */
export async function searchCovers(m: TrackMeta): Promise<CoverCandidate[]> {
  const artist = m.albumArtist || (m.artist !== "Artista desconocido" ? m.artist : "");
  const [a, b] = await Promise.allSettled([fromItunes(m, artist), fromMusicBrainz(m, artist)]);
  if (a.status === "rejected" && b.status === "rejected") throw new Error("network");
  const all = [...(a.status === "fulfilled" ? a.value : []), ...(b.status === "fulfilled" ? b.value : [])];
  const seen = new Set<string>();
  return all.filter((c) => (seen.has(c.url) ? false : (seen.add(c.url), true))).slice(0, 9);
}

/* ---------- Tamaño y mejora en el teléfono ---------- */

/**
 * Recorta las franjas negras de las miniaturas de YouTube (arriba y abajo) y deja la imagen
 * cuadrada. Devuelve null si no tiene franjas claras: una portada oscura no se toca.
 */
export async function trimBars(blob: Blob): Promise<Blob | null> {
  const bmp = await createImageBitmap(blob);
  const { width: w, height: h } = bmp;
  const probe = document.createElement("canvas");
  const pw = Math.min(160, w);
  const ph = Math.min(320, h);
  probe.width = pw;
  probe.height = ph;
  const g = probe.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0, pw, ph);
  const px = g.getImageData(0, 0, pw, ph).data;
  /** Parte de la fila que no es negra. */
  const lit = (y: number) => {
    let n = 0;
    for (let x = 0; x < pw; x++) {
      const i = (y * pw + x) * 4;
      if (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11 > 11) n++;
    }
    return n / pw;
  };
  let top = 0;
  while (top < ph / 2 && lit(top) < 0.03) top++;
  let bottom = 0;
  while (bottom < ph / 2 && lit(ph - 1 - bottom) < 0.03) bottom++;
  const inside = Math.min(ph - 1, top + 3);
  const insideB = Math.max(0, ph - 1 - bottom - 3);
  const ok =
    top > ph * 0.05 && bottom > ph * 0.05 && Math.abs(top - bottom) < ph * 0.05 && top + bottom < ph * 0.7 && lit(inside) > 0.6 && lit(insideB) > 0.6;
  if (!ok) {
    bmp.close();
    return null;
  }
  const y0 = Math.ceil(((top + 1) / ph) * h);
  const y1 = Math.floor(((ph - bottom - 1) / ph) * h);
  const side = Math.min(w, y1 - y0);
  const c = document.createElement("canvas");
  c.width = c.height = side;
  c.getContext("2d")!.drawImage(bmp, (w - side) / 2, y0 + (y1 - y0 - side) / 2, side, side, 0, 0, side, side);
  bmp.close();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("canvas"))), "image/jpeg", 0.92));
}

export function imageSize(src: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => reject(new Error("img"));
    img.src = src;
  });
}

/** Deja la imagen cuadrada y de como mucho `max` px (JPEG). */
export async function normalize(blob: Blob, max = 1500): Promise<Blob> {
  const bmp = await createImageBitmap(blob);
  const side = Math.min(bmp.width, bmp.height);
  if (side <= max && bmp.width === bmp.height && blob.size < 700_000) { bmp.close(); return blob; }
  const out = Math.min(side, max);
  const c = document.createElement("canvas");
  c.width = c.height = out;
  const g = c.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
  bmp.close();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("canvas"))), "image/jpeg", 0.9));
}

/**
 * Mejora sencilla en el teléfono: agranda la portada en pasos suaves y le da un poco de nitidez.
 * No inventa detalles (para eso está la búsqueda en línea), pero se ve menos borrosa.
 */
export async function enhanceLocally(src: string, target = 1200): Promise<Blob> {
  const bmp = await createImageBitmap(await (await fetch(src)).blob());
  const side = Math.min(bmp.width, bmp.height);
  let cur: CanvasImageSource = bmp;
  let size = side;
  let sx = (bmp.width - side) / 2, sy = (bmp.height - side) / 2;
  // Agrandar de a poco (x1.5 cada vez) suaviza los bordes mejor que de un salto.
  while (size < target) {
    const next = Math.min(target, Math.round(size * 1.5));
    const c = document.createElement("canvas");
    c.width = c.height = next;
    const g = c.getContext("2d")!;
    g.imageSmoothingQuality = "high";
    g.drawImage(cur, sx, sy, size, size, 0, 0, next, next);
    cur = c; size = next; sx = sy = 0;
  }
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  g.drawImage(cur, sx, sy, size, size, 0, 0, size, size);
  bmp.close();
  sharpen(g, size, 0.55);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("canvas"))), "image/jpeg", 0.9));
}

/** Máscara de enfoque sencilla (3×3). */
function sharpen(g: CanvasRenderingContext2D, n: number, amount: number) {
  const img = g.getImageData(0, 0, n, n);
  const src = img.data;
  const out = new Uint8ClampedArray(src);
  const k = amount;
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const i = (y * n + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const c = src[i + ch];
        const blur = (src[i + ch - 4] + src[i + ch + 4] + src[i + ch - n * 4] + src[i + ch + n * 4]) / 4;
        out[i + ch] = c + (c - blur) * k * 2;
      }
    }
  }
  img.data.set(out);
  g.putImageData(img, 0, 0);
}
