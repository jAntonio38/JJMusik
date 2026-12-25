// La IA que escucha una canción para encontrar lo que sobra. Todo pasa dentro del teléfono:
// el modelo viene en la app y el sonido no sale de aquí.
import SoundWorker from "./soundIa.worker?worker&inline";
import type { Out } from "./soundIa.worker";
import { IA_RATE, type Cut } from "../helpers/introScan";
import { profileOf, rememberProfile, type SoundProfile } from "../helpers/enhance";
import type { Track } from "../helpers/usePlayer";
import { nativePlayableUrl, needsNativeDecode } from "./nativeDecode";
import type { SongMap } from "../helpers/songMap";
import { crumb } from "./diagnostics";

export interface Scan {
  cuts: Cut[];
  /** Volumen cada 50 ms (dB), para dibujar la onda. */
  level: Float32Array;
  duration: number;
}
/** Más largo que esto suele ser un mix o un podcast, y ocuparía demasiada memoria. */
export const MAX_SCAN = 15 * 60;

/** Decodificada entera, ¿cuánta memoria pediría? Con archivos enormes Android cerraría la app. */
const MAX_BYTES = 240e6;
const tooBig = (t: Track) => t.meta.duration * (t.meta.sampleRate ?? 48_000) * Math.max(2, t.meta.channels ?? 2) * 4 > MAX_BYTES;

let helper: Worker | null = null;
let worker: Promise<Worker> | null = null;
/** Quienes esperan una respuesta: si el trabajador se cae, se enteran todos. */
const waiting = new Set<(e: Error) => void>();
function drop(why: string) {
  helper?.terminate();
  helper = null;
  worker = null;
  for (const f of [...waiting]) f(new Error(why));
  waiting.clear();
}
function getHelper(): Worker {
  if (helper) return helper;
  helper = new SoundWorker();
  helper.onerror = (e) => {
    crumb(`IA: el trabajador falló (${e.message || "sin memoria"})`);
    drop("El teléfono no pudo con esta canción");
  };
  return helper;
}
/** Suelta el modelo y su memoria cuando ya nadie lo usa. */
export function releaseIa() {
  if (!waiting.size) drop("");
}
/** El trabajador con el modelo de IA ya cargado. */
function getWorker(): Promise<Worker> {
  worker ??= (async () => {
    const get = async (f: string) => {
      const r = await fetch(new URL(`ia/${f}`, document.baseURI));
      if (!r.ok) throw new Error("No se encontró el modelo de IA");
      return r.arrayBuffer();
    };
    const [wasm, weights] = await Promise.all([get("yamnet.wasm"), get("yamnet.bin")]);
    const w = getHelper();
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

let turn: Promise<unknown> = Promise.resolve();
/** Las canciones se abren de una en una: enteras ocupan mucha memoria. Si ya no hace falta, ni se abre. */
function inTurn<T>(signal: AbortSignal, job: () => Promise<T>): Promise<T> {
  const mine = turn.then(() => {
    signal.throwIfAborted();
    return job();
  });
  turn = mine.catch(() => undefined);
  return mine;
}
/** Todo el sonido de la canción, a `rate` muestras por segundo. */
async function decode(track: Track, rate: number): Promise<AudioBuffer> {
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
  if (tooBig(track)) throw new Error("El archivo es demasiado grande para revisarlo");
  const t0 = performance.now();
  const [w, buf] = await Promise.all([getWorker(), inTurn(signal, () => decode(track, IA_RATE))]);
  signal.throwIfAborted();
  const pcm = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const x = buf.getChannelData(c);
    for (let i = 0; i < x.length; i++) pcm[i] += x[i] / buf.numberOfChannels;
  }
  const id = ++last;
  const decoded = performance.now();
  return new Promise((resolve, reject) => {
    const fail = (e: Error) => {
      end();
      reject(e);
    };
    const end = () => {
      waiting.delete(fail);
      w.removeEventListener("message", hear);
      signal.removeEventListener("abort", stop);
    };
    const hear = ({ data }: MessageEvent<Out>) => {
      if (data.id !== id) return;
      if ("progress" in data) return onProgress(data.progress);
      end();
      if ("error" in data) return reject(new Error(data.error));
      if (!("cuts" in data)) return;
      crumb(`IA: ${Math.round(data.duration)} s de canción en ${Math.round(performance.now() - decoded)} ms (abrirla, ${Math.round(decoded - t0)})`);
      resolve({ id, cuts: data.cuts, level: data.level, duration: data.duration });
    };
    const stop = () => {
      end();
      w.postMessage({ stop: id });
      reject(signal.reason);
    };
    w.addEventListener("message", hear);
    waiting.add(fail);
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

// ---- Medir una canción para la «Mejora inteligente»
/** null: no se puede o no conviene (archivo enorme, silencio…). Se mide una sola vez. */
export async function measureTrack(track: Track, signal: AbortSignal): Promise<SoundProfile | null> {
  if (tooBig(track) || !(track.meta.duration > 5)) return null;
  // Mientras hacía fila pudo haberse medido.
  return profileOf(track.id) ?? inTurn(signal, async () => profileOf(track.id) ?? measureNow(track));
}
/** Decodifica la canción y se la da al trabajador. */
async function ask<K extends "profile" | "map">(track: Track, want: K) {
  const buf = await decode(track, track.meta.duration > 420 ? 22_050 : 44_100);
  const channels = Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, c) => buf.getChannelData(c).slice());
  const id = ++last;
  const w = getHelper();
  return new Promise<Extract<Out, Record<K, unknown>>[K]>((resolve, reject) => {
    waiting.add(reject);
    const hear = ({ data }: MessageEvent<Out>) => {
      if (data.id !== id) return;
      waiting.delete(reject);
      w.removeEventListener("message", hear);
      if (want in data) resolve((data as Extract<Out, Record<K, unknown>>)[want] as Extract<Out, Record<K, unknown>>[K]);
      else reject(new Error("error" in data ? data.error : ""));
    };
    w.addEventListener("message", hear);
    w.postMessage({ id, channels, rate: buf.sampleRate, map: want === "map" }, channels.map((c) => c.buffer));
  });
}
async function measureNow(track: Track): Promise<SoundProfile | null> {
  const t0 = performance.now();
  const profile = await ask(track, "profile");
  if (profile) rememberProfile(track.id, profile);
  crumb(`mejora: medida en ${Math.round(performance.now() - t0)} ms (${profile?.lufs ?? "sin datos"} LUFS)`);
  return profile;
}

// ---- Mapa de la canción (pestaña Salida)
const maps = new Map<string, SongMap>();
export const mapOf = (id: string) => maps.get(id) ?? null;
export async function mapTrack(track: Track, signal: AbortSignal): Promise<SongMap> {
  const known = maps.get(track.id);
  if (known) return known;
  if (tooBig(track)) throw new Error("El archivo es demasiado grande para dibujarlo");
  return inTurn(signal, async () => {
    const m = await ask(track, "map");
    maps.set(track.id, m);
    // Con las últimas basta: cada mapa se rehace en un par de segundos.
    if (maps.size > 8) maps.delete(maps.keys().next().value!);
    return m;
  });
}
