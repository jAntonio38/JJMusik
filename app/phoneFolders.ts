// Carpetas del teléfono que se quedan en la app (plugin nativo "Folders").
// Las canciones no se copian: se leen directamente de la carpeta con el permiso
// permanente que Android concede al elegirla, y se reproducen desde
// /_jjmusik_cancion/ (SongWebViewClient). Al abrir la app se vuelven a revisar
// para añadir canciones nuevas y quitar las que ya no están.
import { useSyncExternalStore } from "react";
import { Capacitor, registerPlugin } from "@capacitor/core";
import { META_VERSION, type TrackMeta } from "../helpers/readTrackMeta";
import { lyricsFromText } from "../helpers/parseLrc";
import { toast } from "../helpers/toast";
import type { ExternalTrack, Track } from "../helpers/usePlayer";

export interface PhoneFolder {
  uri: string;
  name: string;
  /** false si Android retiró el permiso (p. ej. la carpeta se borró). */
  ok: boolean;
}

interface ScanFile {
  uri: string;
  name: string;
  mime: string;
  size: number;
  modified: number;
  folder: string;
  lrc: boolean;
  art?: string;
}

interface NativeMeta {
  title?: string;
  artist?: string;
  album?: string;
  albumArtist?: string;
  genre?: string;
  composer?: string;
  year?: string;
  mime?: string;
  duration?: string;
  bitrate?: string;
  sampleRate?: string | number;
  bitDepth?: string;
  channels?: number;
  codecMime?: string;
  cover?: string;
}

interface FoldersPlugin {
  list(): Promise<{ folders: PhoneFolder[] }>;
  pick(): Promise<{ uri?: string; name?: string }>;
  remove(o: { uri: string }): Promise<void>;
  scan(o: { uri: string }): Promise<{ name: string; files: ScanFile[] }>;
  meta(o: { uri: string; art?: string }): Promise<NativeMeta>;
  readText(o: { uri: string }): Promise<{ text: string }>;
  saveText(o: { name: string; mime: string; text: string }): Promise<{ saved: boolean; name?: string }>;
}

const Folders = registerPlugin<FoldersPlugin>("Folders");

/** Lo que el módulo necesita del reproductor. */
export interface FolderPlayerApi {
  tracks: Track[];
  addExternalTracks: (items: ExternalTrack[]) => number;
  removeTracks: (ids: string[]) => void;
}

/**
 * Guarda un texto como archivo: en Android pregunta dónde (Descargas, Drive…); en el navegador
 * lo descarga. Devuelve false si se canceló.
 */
export async function saveTextFile(name: string, text: string, mime = "application/json"): Promise<boolean> {
  if (hasPhoneFolders()) return (await Folders.saveText({ name, mime, text })).saved;
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
  return true;
}

export const hasPhoneFolders = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

const ID_PREFIX = "carpeta:";
const songUrl = (uri: string) => `/_jjmusik_cancion/?u=${encodeURIComponent(uri)}`;
const inFolder = (trackId: string, treeUri: string) =>
  trackId.startsWith(`${ID_PREFIX}${treeUri}/document/`);

// ---------- estado compartido (cabecera y menú)

let folders: PhoneFolder[] = [];
let busy = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
let snapshot = { folders, busy };
const getSnapshot = () => snapshot;
const setState = (next: Partial<{ folders: PhoneFolder[]; busy: boolean }>) => {
  if (next.folders) folders = next.folders;
  if (next.busy !== undefined) busy = next.busy;
  snapshot = { folders, busy };
  emit();
};

export function usePhoneFolders() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

async function refreshList(): Promise<PhoneFolder[]> {
  const { folders: list } = await Folders.list();
  setState({ folders: list ?? [] });
  return list ?? [];
}

// ---------- de archivo a canción

const stripExt = (name: string) => name.replace(/\.[^.]+$/, "");
const baseKey = (folder: string, name: string) => `${folder}/${stripExt(name)}`.toLowerCase();

function codecFrom(name: string, mime: string, codecMime: string): string {
  const ext = (name.split(".").pop() ?? "").toLowerCase();
  const raw = `${ext} ${mime} ${codecMime}`.toLowerCase();
  if (/flac/.test(raw)) return "FLAC";
  if (/alac/.test(raw)) return "ALAC";
  if (/opus/.test(raw)) return "Opus";
  if (/vorbis|\bogg\b|oga/.test(raw)) return "Vorbis";
  if (/mpeg|mp3/.test(raw) && !/mp4/.test(raw)) return "MP3";
  if (/wv\b|wavpack/.test(raw)) return "WavPack";
  if (/\bape\b/.test(raw)) return "APE";
  if (/wma|asf/.test(raw)) return "WMA";
  if (/ac4|ac-4/.test(raw)) return "AC-4";
  if (/eac3|ec3|e-ac-3/.test(raw)) return "E-AC-3";
  if (/ac3/.test(raw)) return "AC-3";
  if (/aif/.test(raw)) return "AIFF";
  if (/wav|pcm|raw/.test(raw)) return "WAV";
  if (/aac|mp4a|m4a|mp4/.test(raw)) return "AAC";
  return ext.toUpperCase() || "AUDIO";
}

function dolbyName(codec: string, raw: string): string | undefined {
  if (/joc|atmos/i.test(raw)) return "Dolby Atmos";
  if (codec === "E-AC-3") return "Dolby Digital Plus";
  if (codec === "AC-3") return "Dolby Digital";
  if (codec === "AC-4") return "Dolby AC-4";
  return undefined;
}

const LOSSLESS = new Set(["FLAC", "ALAC", "WAV", "AIFF", "APE", "WavPack"]);

const num = (v: string | number | undefined) => {
  const n = typeof v === "number" ? v : Number.parseFloat(v ?? "");
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

function coverBlob(b64?: string): Blob | undefined {
  if (!b64) return undefined;
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: "image/jpeg" });
  } catch {
    return undefined;
  }
}

async function toTrack(f: ScanFile, lrcUri?: string): Promise<ExternalTrack> {
  let m: NativeMeta = {};
  try {
    m = await Folders.meta({ uri: f.uri, art: f.art });
  } catch {
    // Se usa el nombre del archivo.
  }
  const codec = codecFrom(f.name, m.mime || f.mime, m.codecMime ?? "");
  const year = num(m.year?.match(/\d{4}/)?.[0]);
  const meta: TrackMeta = {
    title: m.title?.trim() || stripExt(f.name),
    artist: m.artist?.trim() || "Artista desconocido",
    album: m.album?.trim() || "",
    albumArtist: m.albumArtist?.trim() || undefined,
    genre: m.genre?.trim() || undefined,
    composer: m.composer?.trim() || undefined,
    year: year ? Math.round(year) : undefined,
    duration: (num(m.duration) ?? 0) / 1000,
    codec,
    dolby: dolbyName(codec, `${m.codecMime ?? ""} ${m.mime ?? ""}`),
    lossless: LOSSLESS.has(codec),
    sampleRate: num(m.sampleRate),
    bitDepth: num(m.bitDepth),
    bitrate: num(m.bitrate),
    channels: num(m.channels),
    cover: coverBlob(m.cover),
    folder: f.folder,
    addedAt: Date.now(),
    metaVersion: META_VERSION,
  };
  if (lrcUri) {
    try {
      const { text } = await Folders.readText({ uri: lrcUri });
      meta.lyrics = lyricsFromText(text, "lrc") ?? undefined;
    } catch {
      // Sin letra.
    }
  }
  return {
    id: `${ID_PREFIX}${f.uri}`,
    file: new File([], f.name, { type: f.mime || "audio/*", lastModified: f.modified || Date.now() }),
    meta,
    src: songUrl(f.uri),
  };
}

/** Revisa una carpeta: añade lo nuevo y quita lo que ya no está. Devuelve [añadidas, quitadas]. */
async function syncFolder(
  folder: PhoneFolder,
  api: () => FolderPlayerApi,
  /** Se llama cuando hay canciones nuevas que leer (para mostrar el aviso). */
  onWork: () => void,
): Promise<[number, number]> {
  const { files } = await Folders.scan({ uri: folder.uri });
  const lrcs = new Map<string, string>();
  for (const f of files) if (f.lrc) lrcs.set(baseKey(f.folder, f.name), f.uri);
  const audio = files.filter((f) => !f.lrc);

  const present = new Set(audio.map((f) => `${ID_PREFIX}${f.uri}`));
  const known = api().tracks.filter((t) => inFolder(t.id, folder.uri));
  const knownIds = new Set(known.map((t) => t.id));
  const missing = known.filter((t) => !present.has(t.id)).map((t) => t.id);
  if (missing.length) api().removeTracks(missing);

  const fresh = audio
    .filter((f) => !knownIds.has(`${ID_PREFIX}${f.uri}`))
    .sort((a, b) => `${a.folder}/${a.name}`.localeCompare(`${b.folder}/${b.name}`, "es", { numeric: true }));
  if (fresh.length) onWork();
  let added = 0;
  const batch: ExternalTrack[] = [];
  const flush = () => {
    if (batch.length) added += api().addExternalTracks(batch.splice(0));
  };
  // Dos a la vez: Android lee las etiquetas rápido, pero sin saturar el disco.
  let next = 0;
  const worker = async () => {
    while (next < fresh.length) {
      const f = fresh[next++];
      batch.push(await toTrack(f, lrcs.get(baseKey(f.folder, f.name))));
      if (batch.length >= 20) flush();
    }
  };
  await Promise.all([worker(), worker()]);
  flush();
  return [added, missing.length];
}

const TOAST_ID = "carpetas-telefono";

async function runSync(list: PhoneFolder[], api: () => FolderPlayerApi, quiet: boolean) {
  if (busy) return;
  setState({ busy: true });
  // Un solo aviso fijo mientras dura todo; no se actualiza por canción
  // (cada actualización repetía su animación y parpadeaba).
  let shown = false;
  const show = () => {
    if (shown) return;
    shown = true;
    toast.loading("Actualizando biblioteca…", { id: TOAST_ID, duration: Infinity });
  };
  if (!quiet) show();
  let added = 0;
  let removed = 0;
  const failed: string[] = [];
  try {
    for (const folder of list) {
      if (!folder.ok) continue;
      try {
        const [a, r] = await syncFolder(folder, api, show);
        added += a;
        removed += r;
      } catch {
        failed.push(folder.name);
      }
    }
  } finally {
    setState({ busy: false });
  }
  if (failed.length) {
    toast.error(`No pude leer la carpeta «${failed[0]}»`, { id: TOAST_ID });
  } else if (added || removed) {
    const parts = [
      added ? `${added} canción${added === 1 ? "" : "es"} nueva${added === 1 ? "" : "s"}` : "",
      removed ? `${removed} ya no está${removed === 1 ? "" : "n"}` : "",
    ].filter(Boolean);
    toast.success("Biblioteca actualizada", { id: TOAST_ID, description: parts.join(" · ") });
  } else if (shown) {
    toast.success("Biblioteca al día", { id: TOAST_ID });
  }
}

/** Al abrir la app: revisa todas las carpetas guardadas. */
export async function syncPhoneFolders(api: () => FolderPlayerApi) {
  if (!hasPhoneFolders()) return;
  let list: PhoneFolder[];
  try {
    list = await refreshList();
  } catch {
    return;
  }
  // Canciones de carpetas que ya no están guardadas: fuera.
  const orphan = api()
    .tracks.filter((t) => t.id.startsWith(ID_PREFIX) && !list.some((f) => inFolder(t.id, f.uri)))
    .map((t) => t.id);
  if (orphan.length) api().removeTracks(orphan);
  const lost = list.filter((f) => !f.ok);
  if (lost.length) {
    toast.error(`Perdí el acceso a «${lost[0].name}»`, {
      description: "Vuelve a añadirla desde Biblioteca › Carpetas",
    });
  }
  await runSync(list, api, true);
}

/** Abre el selector de carpetas de Android y la añade a la biblioteca. */
export async function addPhoneFolder(api: () => FolderPlayerApi) {
  let picked: { uri?: string; name?: string };
  try {
    picked = await Folders.pick();
  } catch {
    toast.error("No pude abrir el selector de carpetas");
    return;
  }
  if (!picked.uri) return;
  const list = await refreshList().catch(() => folders);
  const folder = list.find((f) => f.uri === picked.uri) ?? { uri: picked.uri, name: picked.name ?? "Carpeta", ok: true };
  await runSync([folder], api, false);
}

/** Vuelve a revisar todas las carpetas (botón «Actualizar»). */
export async function rescanPhoneFolders(api: () => FolderPlayerApi) {
  const list = await refreshList().catch(() => folders);
  await runSync(list, api, !list.length);
}

/** Olvida una carpeta: quita sus canciones de la app (los archivos no se tocan). */
export async function removePhoneFolder(folder: PhoneFolder, api: () => FolderPlayerApi) {
  try {
    await Folders.remove({ uri: folder.uri });
  } catch {
    // Igual se quita de la lista.
  }
  const ids = api().tracks.filter((t) => inFolder(t.id, folder.uri)).map((t) => t.id);
  if (ids.length) api().removeTracks(ids);
  await refreshList().catch(() => undefined);
  toast.success(`Carpeta «${folder.name}» quitada`, {
    description: "Tus archivos siguen en el teléfono",
  });
}

/** Al vaciar la biblioteca, también se olvidan las carpetas. */
export async function forgetAllPhoneFolders() {
  if (!hasPhoneFolders()) return;
  const list = await refreshList().catch(() => folders);
  await Promise.all(list.map((f) => Folders.remove({ uri: f.uri }).catch(() => undefined)));
  await refreshList().catch(() => undefined);
}

export const loadPhoneFolders = () => (hasPhoneFolders() ? refreshList().catch(() => folders) : Promise.resolve([]));
