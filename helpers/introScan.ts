// Encuentra lo que no es canción (gente hablando, ruidos, silencio) al principio, al final o en medio.
// Aquí solo está la decisión; quien escucha es el modelo YAMNet (al final del archivo).

/** Clases que devuelve static/ia/yamnet.bin, en su orden (ver tools/yamnet/extraer.py). */
const GROUPS = { speech: [0, 6], sing: [6, 13], music: [13, 17], noise: [17, 59], hiss: [59, 62], tv: [62, 64], quiet: [64, 65] } as const;
export const CLASSES = 65;

export interface SoundFrame {
  /** Segundo en el que está el centro de lo escuchado. */
  t: number;
  speech: number;
  sing: number;
  music: number;
  noise: number;
}

const top = (o: ArrayLike<number>, [a, b]: readonly [number, number]) => {
  let m = 0;
  for (let i = a; i < b; i++) if (o[i] > m) m = o[i];
  return m;
};
export const toFrame = (t: number, o: ArrayLike<number>): SoundFrame => ({
  t,
  speech: top(o, GROUPS.speech),
  sing: top(o, GROUPS.sing),
  music: top(o, GROUPS.music),
  noise: Math.max(top(o, GROUPS.noise), top(o, GROUPS.hiss)),
});

/** Volumen cada 50 ms, en dB respecto al máximo posible. */
export const LEVEL_STEP = 0.05;
export function levels(pcm: Float32Array, rate: number): Float32Array {
  const n = Math.round(rate * LEVEL_STEP);
  const out = new Float32Array(Math.floor(pcm.length / n));
  for (let i = 0; i < out.length; i++) {
    let s = 0;
    for (let k = i * n; k < (i + 1) * n; k++) s += pcm[k] * pcm[k];
    out[i] = 10 * Math.log10(s / n + 1e-10);
  }
  return out;
}

export type CutKind = "voz" | "ruido" | "silencio" | "duracion";
export interface Cut {
  from: number;
  to: number;
  where: "inicio" | "medio" | "final";
  /** Lo que más se oye en ese tramo. */
  kind: CutKind;
  /** Seguro: se propone marcado. Si no, se enseña como «quizá». */
  sure: boolean;
}

const WINDOW = 0.975;

/** Qué tan «canción» suena cada momento (0 a 1), con los vecinos para no saltar por un instante. */
function songness(frames: SoundFrame[]): number[] {
  const raw = frames.map((f) => {
    const song = Math.max(f.music, f.sing);
    // Hablar con música bajita de fondo no es la canción; rapear sobre la pista sí (ahí la música manda).
    const talk = Math.max(0, f.speech - song * 0.9);
    return Math.max(0, Math.min(1, song * 1.15 - talk * 0.8));
  });
  return raw.map((_, i) => {
    const a = raw.slice(Math.max(0, i - 1), i + 2).sort((x, y) => x - y);
    return a[a.length >> 1];
  });
}

const median = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[a.length >> 1] : 0);

/**
 * `official`: lo que dura la canción original, si se sabe. Ayuda a confirmar un corte y a sospechar
 * de una intro que también es música.
 */
export function findCuts(frames: SoundFrame[], level: Float32Array, duration: number, official?: number): Cut[] {
  if (frames.length < 8 || duration < 25) return [];
  const song = songness(frames);
  const at = (t: number) => level[Math.max(0, Math.min(level.length - 1, Math.round(t / LEVEL_STEP)))] ?? -100;
  const loud = median([...level].filter((x) => x > -60));
  const silent = Math.min(-52, loud - 32);

  // ---- Silencio en las orillas
  let first = 0;
  while (first < level.length && level[first] < silent) first++;
  let last = level.length - 1;
  while (last > first && level[last] < silent) last--;
  const head = first * LEVEL_STEP;
  const tail = Math.min(duration, (last + 1) * LEVEL_STEP);

  /** El instante más callado cerca de un corte: ahí no se nota. */
  const quietest = (t: number, before: number, after: number) => {
    let best = t;
    let min = Infinity;
    for (let x = Math.max(head, t - before); x <= Math.min(tail, t + after); x += LEVEL_STEP) {
      // A igual volumen, el más cercano al cambio.
      const v = at(x) + at(x + LEVEL_STEP) + Math.abs(x - t) * 2;
      if (v < min) {
        min = v;
        best = x;
      }
    }
    return best;
  };
  const kindOf = (a: number, b: number): CutKind => {
    const inside = frames.filter((f) => f.t >= a - 0.2 && f.t <= b + 0.2);
    let hush = 0;
    let n = 0;
    for (let x = a; x < b; x += LEVEL_STEP) {
      n++;
      if (at(x) < silent) hush++;
    }
    if (n && hush / n > 0.75) return "silencio";
    const speech = inside.reduce((s, f) => s + f.speech, 0) / Math.max(1, inside.length);
    return speech > 0.3 ? "voz" : "ruido";
  };
  /** Media de «canción» en un tramo. */
  const mean = (a: number, b: number) => {
    let s = 0;
    let n = 0;
    frames.forEach((f, i) => {
      if (f.t >= a && f.t <= b) {
        s += song[i];
        n++;
      }
    });
    return n ? s / n : 0;
  };

  const cuts: Cut[] = [];
  const LIMIT = Math.min(120, duration * 0.45);

  // ---- Principio: hasta donde la música empieza y se queda
  const ON = 0.42;
  const steady = (i: number, dir: 1 | -1) => {
    let good = 0;
    let n = 0;
    for (let k = i; k >= 0 && k < frames.length && Math.abs(frames[k].t - frames[i].t) <= 7; k += dir) {
      n++;
      if (song[k] >= ON) good++;
    }
    return n >= 3 && good / n >= 0.82;
  };
  let start = head;
  const s0 = frames.findIndex((f, i) => f.t >= head && song[i] >= ON && steady(i, 1));
  if (s0 > 0 && frames[s0].t - WINDOW / 2 < LIMIT) {
    const edge = frames[s0].t - WINDOW * 0.35;
    if (edge - head > 1.6) start = quietest(edge, 1.1, 0.7);
  }
  if (start > head || head > 1.2) {
    const talk = start > head;
    // Se deja un respiro antes del primer sonido.
    const to = talk ? start : Math.max(0, head - 0.15);
    const kind = kindOf(0, to);
    cuts.push({ from: 0, to, where: "inicio", kind, sure: kind === "silencio" ? true : mean(0, to - 0.4) < 0.22 && to >= 2 });
  }

  // ---- Final: desde donde la música ya no vuelve
  let end = tail;
  let e0 = -1;
  for (let i = frames.length - 1; i >= 0; i--) {
    if (frames[i].t <= tail && song[i] >= ON && steady(i, -1)) {
      e0 = i;
      break;
    }
  }
  if (e0 >= 0 && duration - frames[e0].t < LIMIT) {
    const edge = frames[e0].t + WINDOW * 0.4;
    if (tail - edge > 2.4) {
      // Una canción que se apaga despacio no se corta: solo si después hay algo más que su cola.
      const after = frames.filter((f) => f.t > edge + 0.5);
      const other = after.some((f) => Math.max(f.speech, f.noise) > 0.45 && at(f.t) > silent + 6);
      if (other) end = quietest(edge, 0.4, 1.4);
    }
  }
  if (end < tail || duration - tail > 2.5) {
    const talk = end < tail;
    const from = talk ? end : Math.min(duration, tail + 0.4);
    const kind = kindOf(from, tail > from ? tail : duration);
    cuts.push({ from, to: duration, where: "final", kind, sure: kind === "silencio" ? true : mean(from + 0.4, tail) < 0.22 });
  }

  // ---- En medio: solo tramos largos y claros, y nunca marcados de entrada
  const a0 = cuts.find((c) => c.where === "inicio")?.to ?? 0;
  const b0 = cuts.find((c) => c.where === "final")?.from ?? duration;
  for (let i = 0; i < frames.length; ) {
    if (frames[i].t < a0 + 4 || frames[i].t > b0 - 4 || song[i] >= 0.2) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < frames.length && frames[j + 1].t < b0 - 2 && song[j + 1] < 0.32) j++;
    const from = frames[i].t - WINDOW * 0.35;
    const to = frames[j].t + WINDOW * 0.35;
    if (to - from >= 3.5 && to < b0 - 3) {
      const a = quietest(from, 0.8, 0.5);
      const b = quietest(to, 0.5, 0.8);
      cuts.push({ from: a, to: b, where: "medio", kind: kindOf(a, b), sure: false });
    }
    i = j + 1;
  }

  // ---- La duración original confirma, desmiente o hace sospechar
  if (official && official > 25) {
    const extra = duration - official;
    const cut = (c: Cut) => c.to - c.from;
    const edges = cuts.filter((c) => c.where !== "medio" && c.kind !== "silencio");
    const sum = edges.reduce((s, c) => s + cut(c), 0);
    if (edges.length) {
      if (extra > 2 && Math.abs(extra - sum) <= Math.max(3, sum * 0.25)) for (const c of edges) c.sure = true;
      // Dura lo mismo que la original (o menos): eso que suena raro es parte de la canción.
      else if (extra < Math.min(1.5, sum * 0.3)) for (const c of edges) c.sure = false;
    } else if (extra >= 5 && extra < LIMIT) {
      // Sobra tiempo pero todo suena a música: se busca una pausa justo donde debería empezar o terminar.
      const dip = (t: number) => {
        const x = quietest(t, 2.5, 2.5);
        return { x, deep: loud - (at(x) + at(x + LEVEL_STEP)) / 2 };
      };
      const s = dip(extra);
      const e = dip(official);
      if (s.deep > 14 && s.deep >= e.deep) cuts.push({ from: 0, to: s.x, where: "inicio", kind: "duracion", sure: false });
      else if (e.deep > 14) cuts.push({ from: e.x, to: duration, where: "final", kind: "duracion", sure: false });
    }
  }
  return cuts.sort((x, y) => x.from - y.from);
}

// ---- El oído: carga el motor de static/ia. Sirve igual en la app y en las pruebas.
export const IA_RATE = 16000;
/** Cuánto escucha cada vez: 0.975 s. */
export const IA_WINDOW = 15600;

interface Engine {
  memory: WebAssembly.Memory;
  reserve(size: number): number;
  init(ptr: number, size: number): number;
  wave(): number;
  out(): number;
  run(): number;
}

export async function createYamnet(wasm: BufferSource, weights: Uint8Array) {
  const { instance } = await WebAssembly.instantiate(wasm, { m: { log: Math.log, exp: Math.exp, cos: Math.cos, sin: Math.sin } });
  const e = instance.exports as unknown as Engine;
  const at = e.reserve(weights.length);
  new Uint8Array(e.memory.buffer, at, weights.length).set(weights);
  if (e.init(at, weights.length) !== CLASSES) throw new Error("El modelo de IA está dañado");
  /** Escucha 0.975 s a partir de `from` (muestras). */
  return (pcm: Float32Array, from: number): SoundFrame => {
    const w = new Float32Array(e.memory.buffer, e.wave(), IA_WINDOW);
    w.fill(0);
    w.set(pcm.subarray(from, Math.min(pcm.length, from + IA_WINDOW)));
    e.run();
    return toFrame((from + IA_WINDOW / 2) / IA_RATE, new Float32Array(e.memory.buffer, e.out(), CLASSES));
  };
}

/** Dónde escuchar: fino en las orillas, que es donde suele sobrar algo, y más suelto en medio. */
export function plan(samples: number): number[] {
  const secs = samples / IA_RATE;
  const at: number[] = [];
  for (let t = 0; t + 0.5 < secs; t += t < 45 || t > secs - 45 ? 0.4875 : 0.975) at.push(Math.round(t * IA_RATE));
  return at;
}
