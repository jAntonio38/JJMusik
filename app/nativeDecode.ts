// Formatos que el motor web de Android no reproduce (Dolby AC-3 / E-AC-3 / Atmos, y
// cualquiera que dé error): los decodifica el teléfono con su propio códec (plugin
// nativo "Decoder") a un WAV estéreo que el reproductor sí entiende.
import { Capacitor, registerPlugin } from "@capacitor/core";
import type { Track } from "../helpers/usePlayer";
import { toast } from "../helpers/toast";
import { crumb } from "./diagnostics";

interface DecodeResult {
  url: string;
  /** Ya suena mientras se termina de convertir. */
  streaming?: boolean;
  duration: number;
  decoder?: string;
  mime?: string;
  channels?: number;
  sampleRate?: number;
}

interface DecoderPlugin {
  decode(o: { key: string; uri?: string; input?: string }): Promise<DecodeResult>;
  write(o: { name: string; data: string; append: boolean }): Promise<void>;
  codecs(): Promise<{ names: string[]; types: string[] }>;
}

const Decoder = registerPlugin<DecoderPlugin>("Decoder");

export const canNativeDecode = () =>
  Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android";

/** Códecs que el motor web de Android nunca reproduce: se decodifican antes de empezar. */
const WEB_UNSUPPORTED = /^(AC-3|E-AC-3|AC-4|TrueHD|DTS)/i;

// Canciones que el motor web ya no pudo leer una vez: la próxima van directo al teléfono.
const REMEMBER_KEY = "jjmusik-convertir";
const remembered: Set<string> = (() => {
  try {
    const v = JSON.parse(localStorage.getItem(REMEMBER_KEY) ?? "[]");
    return new Set(Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);
  } catch {
    return new Set<string>();
  }
})();

export function rememberNative(t: Track) {
  if (remembered.has(t.id)) return;
  remembered.add(t.id);
  // Como mucho 3000: se olvidan las más antiguas.
  const list = [...remembered].slice(-3000);
  try {
    localStorage.setItem(REMEMBER_KEY, JSON.stringify(list));
  } catch {
    // Sin memoria: se volverá a detectar.
  }
}

export const needsNativeDecode = (t: Track) =>
  canNativeDecode() && (WEB_UNSUPPORTED.test(t.meta.codec) || !!t.meta.dolby || remembered.has(t.id));

/** Lo que se sabe de cada canción decodificada (para la pestaña Salida). */
export const decodedInfo = new Map<string, DecodeResult>();

const pending = new Map<string, Promise<string>>();

// Nombre estable para la caché a partir del id de la canción.
function keyFor(t: Track): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.id.length; i++) {
    h ^= t.id.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `d2${h.toString(16)}${t.id.length.toString(16)}`;
}

const contentUri = (t: Track) => {
  if (!t.src) return undefined;
  const u = new URL(t.src, "https://localhost").searchParams.get("u");
  return u ?? undefined;
};

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",", 2)[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Canciones añadidas con «Añadir»: se pasan los bytes al teléfono por trozos. */
async function upload(file: Blob, name: string) {
  const CHUNK = 768 * 1024;
  for (let off = 0; off < file.size; off += CHUNK) {
    const data = await toBase64(file.slice(off, off + CHUNK));
    await Decoder.write({ name, data, append: off > 0 });
  }
}

const TOAST_ID = "audio-nativo";

/**
 * URL reproducible de la canción, decodificada por el teléfono. Se guarda en caché:
 * la segunda vez es instantáneo. `quiet` evita el aviso (al recuperar la última canción).
 */
export function nativePlayableUrl(t: Track, quiet = false): Promise<string> {
  const key = keyFor(t);
  const running = pending.get(key);
  if (running) return running;
  const job = (async () => {
    const slow = quiet
      ? 0
      : window.setTimeout(() => {
          toast.loading(t.meta.dolby || /AC-3|AC-4/i.test(t.meta.codec) ? "Preparando audio Dolby…" : "Preparando audio…", {
            id: TOAST_ID,
            duration: Infinity,
          });
        }, 350);
    try {
      const uri = contentUri(t);
      let res: DecodeResult;
      if (uri) {
        res = await Decoder.decode({ key, uri });
      } else {
        try {
          // Puede que ya esté en caché de una vez anterior.
          res = await Decoder.decode({ key, input: "ninguno" });
        } catch {
          await upload(t.file, key);
          res = await Decoder.decode({ key, input: key });
        }
      }
      decodedInfo.set(t.id, res);
      crumb(`decodificado ${t.meta.codec}: ${res.decoder ?? "caché"}${res.streaming ? " (sonando mientras convierte)" : ""}`);
      return res.url;
    } catch (e) {
      crumb(`no se pudo decodificar ${t.meta.codec}: ${(e as Error)?.message ?? e}`);
      throw e;
    } finally {
      window.clearTimeout(slow);
      if (!quiet) toast.dismiss(TOAST_ID);
    }
  })();
  pending.set(key, job);
  job.catch(() => pending.delete(key));
  return job;
}

/** Texto para el aviso cuando ni el teléfono puede con el formato. */
export function decodeErrorText(e: unknown, t: Track): string {
  const code = (e as { code?: string })?.code;
  const detail = (e as Error)?.message ? ` (${(e as Error).message.slice(0, 140)})` : "";
  if (code === "NO_DECODER") return `No hay decodificador para ${t.meta.codec}${detail}.`;
  if (!WEB_UNSUPPORTED.test(t.meta.codec) && !t.meta.dolby) {
    // AAC, MP3, FLAC…: si ni la app ni el teléfono lo leen, casi siempre es el archivo.
    return `Ni la app ni el teléfono pudieron leer este ${t.meta.codec}: puede estar dañado, incompleto o protegido. El detalle está en Acerca de › Registro de la app.`;
  }
  return `No se pudo decodificar ${t.meta.codec}${detail}.`;
}

export const listDecoders = () => Decoder.codecs();

/** Olvida la URL guardada (p. ej. si la caché se borró y hay que decodificar otra vez). */
export const forgetDecoded = (t: Track) => pending.delete(keyFor(t));
