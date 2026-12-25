// Trabajador aparte: escuchar una canción entera lleva unos segundos y la pantalla no debe trabarse.
import { measure, type SoundProfile } from "../helpers/enhance";
import { songMap, type SongMap } from "../helpers/songMap";
import { createYamnet, findCuts, levels, plan, IA_RATE, type Cut, type SoundFrame } from "../helpers/introScan";

type In = { wasm: ArrayBuffer; weights: ArrayBuffer } | { id: number; pcm: Float32Array } | { id: number; official: number } | { stop: number } | { id: number; channels: Float32Array[]; rate: number; map?: boolean };
export type Out = { id: number; progress: number } | { id: number; cuts: Cut[]; level: Float32Array; duration: number } | { id: number; profile: SoundProfile | null } | { id: number; map: SongMap } | { id: number; error: string };

const ctx = self as unknown as { postMessage(m: Out): void; onmessage: ((e: MessageEvent<In>) => void) | null };
let engine: ReturnType<typeof createYamnet> | null = null;
let stopped = -1;
/** Lo último que se escuchó: si llega la duración original, se decide otra vez sin volver a escuchar. */
let heard: { id: number; frames: SoundFrame[]; level: Float32Array; duration: number } | null = null;

ctx.onmessage = async ({ data }) => {
  if ("wasm" in data) {
    engine = createYamnet(data.wasm, new Uint8Array(data.weights));
    engine.catch(() => undefined);
    return;
  }
  if ("stop" in data) {
    stopped = Math.max(stopped, data.stop);
    return;
  }
  const { id } = data;
  try {
    if ("channels" in data) {
      if (data.map) ctx.postMessage({ id, map: songMap(data.channels, data.rate) });
      else ctx.postMessage({ id, profile: measure(data.channels, data.rate) });
      return;
    }
    if ("official" in data) {
      if (heard?.id === id) ctx.postMessage({ id, cuts: findCuts(heard.frames, heard.level, heard.duration, data.official), level: heard.level, duration: heard.duration });
      return;
    }
    if (!engine) throw new Error("La IA no cargó");
    const listen = await engine;
    const { pcm } = data;
    const duration = pcm.length / IA_RATE;
    const level = levels(pcm, IA_RATE);
    const at = plan(pcm.length);
    const frames: SoundFrame[] = [];
    let told = performance.now();
    for (let i = 0; i < at.length; i++) {
      frames.push(listen(pcm, at[i]));
      if (performance.now() - told > 120) {
        ctx.postMessage({ id, progress: i / at.length });
        // Un respiro para enterarse si ya no hace falta seguir.
        await new Promise((r) => setTimeout(r));
        if (stopped >= id) return;
        told = performance.now();
      }
    }
    heard = { id, frames, level, duration };
    ctx.postMessage({ id, cuts: findCuts(frames, level, duration), level, duration });
  } catch (e) {
    ctx.postMessage({ id, error: e instanceof Error ? e.message : String(e) });
  }
};
