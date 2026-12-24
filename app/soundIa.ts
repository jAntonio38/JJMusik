// La IA que escucha una canción para encontrar lo que sobra. Todo pasa dentro del teléfono:
// el modelo viene en la app y el sonido no sale de aquí.
import SoundWorker from "./soundIa.worker?worker&inline";
import type { Out } from "./soundIa.worker";
import { IA_RATE, type Cut } from "../helpers/introScan";
import type { Track } from "../helpers/usePlayer";
import { nativePlayableUrl, needsNativeDecode } from "./nativeDecode";
import { crumb } from "./diagnostics";

export interface Scan {
  cuts: Cut[];
  /** Volumen cada 50 ms (dB), para dibujar la onda. */
  level: Float32Array;
  duration: number;
}
/** Más largo que esto suele ser un mix o un podcast, y ocuparía demasiada memoria. */
export const MAX_SCAN = 15 * 60;

let worker: Promise<Worker> | null = null;
function getWorker(): Promise<Worker> {
  worker ??= (async () => {
    const get = async (f: string) => {
      const r = await fetch(new URL(`ia/${f}`, document.baseURI));
      if (!r.ok) throw new Error("No se encontró el modelo de IA");
      return r.arrayBuffer();
    };
    const [wasm, weights] = await Promise.all([get("yamnet.wasm"), get("yamnet.bin")]);
    const w = new SoundWorker();
    w.postMessage({ wasm, weights }, [wasm, weights]);
    return w;
  })();
  worker.catch(() => (worker = null));
  return worker;
}

/** Dirección de la canción que el navegador sabe leer, y si hay que soltarla después. */
export async function readableUrl(track: Track): Promise<{ url: string; done: () => void }> {
  if (needsNativeDecode(track)) return { url: await nativePlayableUrl(track, true), done: () => undefined };
  if (track.src) return { url: track.src, done: () => undefined };
  const url = URL.createObjectURL(track.file);
  return { url, done: () => URL.revokeObjectURL(url) };
}

/** Todo el sonido de la canción, a `rate` muestras por segundo. */
export async function decodeAll(track: Track, rate: number): Promise<AudioBuffer> {
  const { url, done } = await readableUrl(track);
  try {
    const r = await fetch(url);
    if (!r.ok) throw new Error("No se pudo leer el archivo");
    const data = await r.arrayBuffer();
    return await new OfflineAudioContext(1, 1, rate).decodeAudioData(data);
  } finally {
    done();
  }
}

let last = 0;
/** Escucha la canción. `signal` la detiene; `onProgress` va de 0 a 1. */
export async function scanTrack(track: Track, onProgress: (p: number) => void, signal: AbortSignal): Promise<Scan & { id: number }> {
  if (track.meta.duration > MAX_SCAN) throw new Error("Dura más de 15 minutos: parece un mix, no una canción");
  const t0 = performance.now();
  const [w, buf] = await Promise.all([getWorker(), decodeAll(track, IA_RATE)]);
  signal.throwIfAborted();
  const pcm = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const x = buf.getChannelData(c);
    for (let i = 0; i < x.length; i++) pcm[i] += x[i] / buf.numberOfChannels;
  }
  const id = ++last;
  const decoded = performance.now();
  return new Promise((resolve, reject) => {
    const end = () => {
      w.removeEventListener("message", hear);
      signal.removeEventListener("abort", stop);
    };
    const hear = ({ data }: MessageEvent<Out>) => {
      if (data.id !== id) return;
      if ("progress" in data) return onProgress(data.progress);
      end();
      if ("error" in data) return reject(new Error(data.error));
      crumb(`IA: ${Math.round(data.duration)} s de canción en ${Math.round(performance.now() - decoded)} ms (abrirla, ${Math.round(decoded - t0)})`);
      resolve({ id, cuts: data.cuts, level: data.level, duration: data.duration });
    };
    const stop = () => {
      end();
      w.postMessage({ stop: id });
      reject(signal.reason);
    };
    w.addEventListener("message", hear);
    signal.addEventListener("abort", stop);
    w.postMessage({ id, pcm }, [pcm.buffer]);
  });
}

/** Vuelve a decidir sabiendo cuánto dura la original (solo con la última canción escuchada). */
export async function judgeWith(id: number, official: number): Promise<Cut[] | null> {
  const w = await getWorker();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => finish(null), 3000);
    const finish = (c: Cut[] | null) => {
      window.clearTimeout(timer);
      w.removeEventListener("message", hear);
      resolve(c);
    };
    const hear = ({ data }: MessageEvent<Out>) => data.id === id && "cuts" in data && finish(data.cuts);
    w.addEventListener("message", hear);
    w.postMessage({ id, official });
  });
}
