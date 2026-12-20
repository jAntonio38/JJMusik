import { parseBlob } from "music-metadata";
import { lyricsFromText, type Lyrics } from "./parseLrc";

export interface TrackMeta {
  title: string;
  artist: string;
  album: string;
  /** Seconds; 0 when the file does not say. */
  duration: number;
  /** Short label shown in the badge: FLAC, MP3, WAV, Opus... */
  codec: string;
  lossless: boolean;
  sampleRate?: number;
  bitDepth?: number;
  /** bits per second */
  bitrate?: number;
  channels?: number;
  cover?: Blob;
  lyrics?: Lyrics;
  /** Set when the file is Dolby audio: "Dolby Digital", "Dolby Digital Plus", "Dolby TrueHD" or "Dolby Atmos". */
  dolby?: string;
  albumArtist?: string;
  genre?: string;
  year?: number;
  composer?: string;
  /** Folder the file came from ("Música/Rock/Álbum"), when the browser says. */
  folder?: string;
  /** When the song was added to the library (ms). */
  addedAt?: number;
  /** Bumped when new tags are read, so older libraries are re-read once. */
  metaVersion?: number;
}

export const META_VERSION = 2;

const stripExt = (name: string) => name.replace(/\.[^.]+$/, "");

function codecLabel(
  codec: string | undefined,
  container: string | undefined,
  ext: string,
): string {
  const raw = `${codec ?? ""} ${container ?? ""}`;
  if (/flac/i.test(raw)) return "FLAC";
  if (/layer ?3|mp3/i.test(raw)) return "MP3";
  if (/alac/i.test(raw)) return "ALAC";
  if (/opus/i.test(raw)) return "Opus";
  if (/vorbis/i.test(raw)) return "Vorbis";
  if (/wavpack/i.test(raw)) return "WavPack";
  if (/monkey|\bape\b/i.test(raw)) return "APE";
  if (/windows media|wma|asf/i.test(raw)) return "WMA";
  if (/aac|mpeg-4 audio|mp4a/i.test(raw)) return "AAC";
  if (/pcm|wav|aiff|aifc/i.test(raw)) {
    return /aif/i.test(raw) || /^AIF/.test(ext) ? "AIFF" : "WAV";
  }
  return ext || "AUDIO";
}

function dolbyInfo(
  codec: string | undefined,
  container: string | undefined,
  profile: string | undefined,
  ext: string,
): { codec: string; name: string } | null {
  const raw = `${codec ?? ""} ${container ?? ""} ${profile ?? ""}`;
  const atmos = /atmos|joc/i.test(raw);
  if (/truehd|mlp/i.test(raw) || ext === "THD") {
    return { codec: "TrueHD", name: atmos ? "Dolby Atmos" : "Dolby TrueHD" };
  }
  if (/e-?ac-?3|ec-?3|digital plus/i.test(raw) || ext === "EAC3" || ext === "EC3") {
    return { codec: "E-AC-3", name: atmos ? "Dolby Atmos" : "Dolby Digital Plus" };
  }
  if (/\bac-?3\b/i.test(raw) || ext === "AC3") {
    return { codec: "AC-3", name: "Dolby Digital" };
  }
  if (/dolby/i.test(raw)) return { codec: ext || "Dolby", name: "Dolby" };
  return null;
}

interface RawLyricsTag {
  text?: string;
  syncText?: { text: string; timestamp?: number }[];
}

function readEmbeddedLyrics(common: unknown): Lyrics | undefined {
  const tag = (common as { lyrics?: RawLyricsTag[] }).lyrics?.[0];
  if (!tag) return undefined;
  const synced = tag.syncText?.filter((l) => l.timestamp != null);
  if (synced && synced.length > 1) {
    return {
      lines: synced
        .map((l) => ({ time: (l.timestamp ?? 0) / 1000, text: l.text.trim() }))
        .sort((a, b) => a.time - b.time),
      source: "archivo",
    };
  }
  if (tag.text) return lyricsFromText(tag.text, "archivo") ?? undefined;
  return undefined;
}

/**
 * Reads tags (ID3, Vorbis/FLAC, MP4...) and technical info from an audio file.
 * Never throws: falls back to the file name when the tags can't be read.
 */
export async function readTrackMeta(file: File): Promise<TrackMeta> {
  const ext = (file.name.split(".").pop() ?? "").toUpperCase();
  const fallback: TrackMeta = {
    title: stripExt(file.name),
    artist: "Artista desconocido",
    album: "",
    duration: 0,
    codec: ext || "AUDIO",
    lossless: /^(FLAC|WAV|WAVE|AIF|AIFF|AIFC|ALAC|APE|WV)$/.test(ext),
  };

  try {
    const parsed = await parseBlob(file, { duration: true });
    const { common, format } = parsed;
    const pic = common.picture?.[0];
    const dolby = dolbyInfo(format.codec, format.container, format.codecProfile, ext);
    const genre = common.genres?.map((g: string) => g.trim()).find(Boolean);
    const composer = common.composers?.map((c: string) => c.trim()).find(Boolean);
    return {
      title: common.title?.trim() || fallback.title,
      artist: common.artist?.trim() || fallback.artist,
      album: common.album?.trim() || "",
      albumArtist: common.albumArtist?.trim() || undefined,
      genre: genre || undefined,
      year: common.year && common.year > 0 ? common.year : undefined,
      composer: composer || undefined,
      metaVersion: META_VERSION,
      duration: format.duration ?? 0,
      codec: dolby?.codec ?? codecLabel(format.codec, format.container, ext),
      dolby: dolby?.name,
      lossless: format.lossless ?? fallback.lossless,
      sampleRate: format.sampleRate,
      bitDepth: format.bitsPerSample,
      bitrate: format.bitrate,
      channels: format.numberOfChannels,
      cover: pic
        ? new Blob([pic.data as BlobPart], { type: pic.format || "image/jpeg" })
        : undefined,
      lyrics: readEmbeddedLyrics(common),
    };
  } catch {
    return { ...fallback, metaVersion: META_VERSION };
  }
}
