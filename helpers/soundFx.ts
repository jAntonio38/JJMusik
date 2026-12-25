// Efectos de sonido: cambiar el tono y sonido envolvente (3D y 8D). Apagados no existen: el sonido
// pasa directo, idéntico. Cada uno se mete entre dos puntos de la cadena con un fundido corto.

export type Space = "off" | "3d" | "8d";
export interface FxSettings {
  /** Semitonos: 0 es el original. */
  pitch: number;
  space: Space;
}
export const PITCH_MAX = 6;
export const TEMPO_MIN = 0.5;
export const TEMPO_MAX = 2;
const KEY = "jjmusik-efectos";

export function cleanFx(v: unknown): FxSettings {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const p = typeof o.pitch === "number" && Number.isFinite(o.pitch) ? Math.round(o.pitch * 2) / 2 : 0;
  return { pitch: Math.max(-PITCH_MAX, Math.min(PITCH_MAX, p)) + 0, space: o.space === "3d" || o.space === "8d" ? o.space : "off" };
}
export function readFx(): FxSettings {
  try {
    return cleanFx(JSON.parse(localStorage.getItem(KEY) ?? "{}"));
  } catch {
    return cleanFx(null);
  }
}
export function saveFx(f: FxSettings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(f));
  } catch {
    // Valdrá hasta cerrar la app.
  }
}
/** Tempo a pasos de 5 %, sin arrastrar decimales. */
export const cleanTempo = (r: number) => Math.round(Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, r)) * 20) / 20;

const ramp = (ctx: BaseAudioContext, p: AudioParam, to: number, secs: number) => {
  const now = p.value;
  p.cancelScheduledValues(ctx.currentTime);
  p.setValueAtTime(now, ctx.currentTime);
  p.linearRampToValueAtTime(to, ctx.currentTime + secs);
};

/** Un hueco en la cadena donde se puede poner y quitar un efecto sin cortes. */
class Slot {
  private dry: GainNode;
  private live: { input: AudioNode; wet: GainNode } | null = null;
  private ctx: BaseAudioContext;
  private from: AudioNode;
  private to: AudioNode;
  constructor(ctx: BaseAudioContext, from: AudioNode, to: AudioNode) {
    this.ctx = ctx;
    this.from = from;
    this.to = to;
    this.dry = ctx.createGain();
    from.connect(this.dry);
    this.dry.connect(to);
  }
  put(fx: { input: AudioNode; output: AudioNode } | null, secs = 0.08, gone?: () => void) {
    const old = this.live;
    if (old && fx && old.input === fx.input) return;
    this.live = null;
    if (old) {
      ramp(this.ctx, old.wet.gain, 0, secs);
      window.setTimeout(
        () => {
          // Si mientras tanto se volvió a poner, sigue conectado.
          if (this.live?.input !== old.input) this.from.disconnect(old.input);
          old.wet.disconnect();
          gone?.();
        },
        secs * 1000 + 200,
      );
    }
    if (fx) {
      const wet = this.ctx.createGain();
      wet.gain.value = 0;
      this.from.connect(fx.input);
      fx.output.connect(wet);
      wet.connect(this.to);
      this.live = { input: fx.input, wet };
      ramp(this.ctx, wet.gain, 1, secs);
    }
    ramp(this.ctx, this.dry.gain, fx ? 0 : 1, secs);
  }
}

/** Ningún golpe pasa del máximo. Se descuenta lo que el compresor del navegador sube solo. */
function guard(ctx: BaseAudioContext) {
  const limit = -2;
  const ratio = 20;
  const c = ctx.createDynamicsCompressor();
  c.threshold.value = limit;
  c.ratio.value = ratio;
  c.knee.value = 0;
  c.attack.value = 0.002;
  c.release.value = 0.14;
  const g = ctx.createGain();
  g.gain.value = 10 ** ((-0.6 * (-limit + limit / ratio)) / 20);
  c.connect(g);
  return { input: c, output: g };
}

// ---- Tono
interface StretchNode extends AudioWorkletNode {
  schedule(o: { active?: boolean; semitones?: number }): Promise<unknown>;
  latency(): Promise<number>;
}
type StretchFactory = (ctx: BaseAudioContext, o: AudioWorkletNodeOptions) => Promise<StretchNode>;

export class PitchFx {
  private slot: Slot;
  private ctx: BaseAudioContext;
  private made: Promise<{ node: StretchNode; fx: { input: AudioNode; output: AudioNode }; delay: number }> | null = null;
  private want = 0;
  private on = false;
  /** Segundos que el sonido sale después por culpa del cambio de tono. */
  delay = 0;
  constructor(ctx: BaseAudioContext, from: AudioNode, to: AudioNode) {
    this.ctx = ctx;
    this.slot = new Slot(ctx, from, to);
  }
  private make() {
    this.made ??= (async () => {
      const url = new URL("tono/stretch.js", document.baseURI).href;
      const { default: create } = (await import(/* @vite-ignore */ url)) as { default: StretchFactory };
      const node = await create(this.ctx, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2] });
      const g = guard(this.ctx);
      node.connect(g.input);
      return { node, fx: { input: node, output: g.output }, delay: await node.latency() };
    })();
    this.made.catch(() => (this.made = null));
    return this.made;
  }
  /** Lanza un error si este teléfono no puede. */
  async set(semitones: number): Promise<void> {
    this.want = semitones;
    if (!semitones) {
      if (!this.on) return;
      this.on = false;
      this.delay = 0;
      this.slot.put(null);
      return;
    }
    const m = await this.make();
    // Mientras cargaba se pudo mover otra vez, o volver a 0.
    if (!this.want) return;
    await m.node.schedule({ active: true, semitones: this.want });
    if (!this.want || this.on) return;
    this.on = true;
    this.delay = m.delay;
    this.slot.put(m.fx);
  }
}

// ---- Envolvente
/** Eco cortito de una sala pequeña, siempre el mismo. */
function room(ctx: BaseAudioContext, secs: number) {
  const n = Math.round(ctx.sampleRate * secs);
  const b = ctx.createBuffer(2, n, ctx.sampleRate);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  for (let c = 0; c < 2; c++) {
    const x = b.getChannelData(c);
    let soft = 0;
    for (let i = Math.round(ctx.sampleRate * 0.006); i < n; i++) {
      // Los agudos de una sala se apagan antes que los graves.
      soft += (rnd() - soft) * (0.75 - 0.5 * (i / n));
      x[i] = soft * (1 - i / n) ** 2 * Math.exp((-5 * i) / n);
    }
  }
  const node = ctx.createConvolver();
  node.buffer = b;
  return node;
}

export function buildSpace(ctx: BaseAudioContext, kind: "3d" | "8d") {
  const input = ctx.createGain();
  const out = guard(ctx);
  const filter = (type: BiquadFilterType, f: number, q: number) => {
    const n = ctx.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q;
    return n;
  };
  const gain = (v: number) => {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  };
  const master = gain(kind === "3d" ? 0.9 : 1);
  master.connect(out.input);
  // Los graves se quedan al centro: ahí no se nota la dirección y así no pierden fuerza.
  // (En contrafase, como en los cruces de bocinas, para que al sumarse no se cancelen. Q en dB.)
  const q = 20 * Math.log10(0.5);
  const low = filter("lowpass", 150, q);
  const high = filter("highpass", 150, q);
  input.connect(low).connect(gain(kind === "3d" ? -1.55 : -1.6)).connect(master);
  // Colocar el sonido alrededor le quita brillo: se le devuelve antes.
  const shine = filter("highshelf", 5000, 0);
  shine.gain.value = kind === "3d" ? 5 : 6;
  input.connect(high).connect(shine);
  const split = ctx.createChannelSplitter(2);
  shine.connect(split);

  const speaker = () => {
    const p = ctx.createPanner();
    p.panningModel = "HRTF";
    p.distanceModel = "linear";
    p.rolloffFactor = 0;
    return p;
  };
  const stops: (() => void)[] = [];
  if (kind === "3d") {
    const place = (channel: number, deg: number, level: number, late = 0, dull = 0) => {
      const p = speaker();
      p.positionX.value = Math.sin((deg * Math.PI) / 180);
      p.positionZ.value = -Math.cos((deg * Math.PI) / 180);
      const g = gain(level);
      split.connect(g, channel);
      let last: AudioNode = g;
      if (late) {
        const d = ctx.createDelay(0.1);
        d.delayTime.value = late;
        last = last.connect(d);
      }
      if (dull) last = last.connect(filter("lowpass", dull, 0));
      last.connect(p).connect(master);
    };
    place(0, -62, 0.78);
    place(1, 62, 0.78);
    place(0, -128, 0.42, 0.013, 7000);
    place(1, 128, 0.42, 0.017, 7000);
    high.connect(gain(0.3)).connect(master);
  } else {
    // Una vuelta cada 12 segundos. Las dos «bocinas» giran juntas para no perder el estéreo.
    const HZ = 1 / 12;
    const turn = (p: PannerNode, phase: number) => {
      const wave = (param: AudioParam, cos: number, sin: number) => {
        const o = ctx.createOscillator();
        o.setPeriodicWave(ctx.createPeriodicWave(new Float32Array([0, cos]), new Float32Array([0, sin]), { disableNormalization: true }));
        o.frequency.value = HZ;
        param.value = 0;
        o.connect(param);
        o.start();
        stops.push(() => o.stop());
      };
      wave(p.positionX, Math.sin(phase), Math.cos(phase));
      wave(p.positionZ, -Math.cos(phase), Math.sin(phase));
    };
    // Además del oído «virtual», el volumen pasa de un lado a otro: así el giro se siente claro.
    const side = ctx.createStereoPanner();
    const swing = ctx.createOscillator();
    const wide = gain(0.8);
    swing.frequency.value = HZ;
    swing.connect(wide).connect(side.pan);
    swing.start();
    stops.push(() => swing.stop());
    high.connect(side).connect(gain(0.5)).connect(master);
    for (const c of [0, 1]) {
      const p = speaker();
      const g = gain(0.62);
      split.connect(g, c);
      g.connect(p).connect(master);
      turn(p, ((c ? 22 : -22) * Math.PI) / 180);
    }
  }
  const echo = room(ctx, kind === "3d" ? 0.35 : 0.6);
  high.connect(echo).connect(gain(kind === "3d" ? 0.16 : 0.22)).connect(master);
  return { input: input as AudioNode, output: out.output as AudioNode, stop: () => stops.forEach((f) => f()) };
}

export class SpaceFx {
  private slot: Slot;
  private ctx: BaseAudioContext;
  private now: { kind: Space; stop: () => void } = { kind: "off", stop: () => undefined };
  constructor(ctx: BaseAudioContext, from: AudioNode, to: AudioNode) {
    this.ctx = ctx;
    this.slot = new Slot(ctx, from, to);
  }
  set(kind: Space) {
    if (kind === this.now.kind) return;
    const old = this.now.stop;
    const fx = kind === "off" ? null : buildSpace(this.ctx, kind);
    this.now = { kind, stop: fx?.stop ?? (() => undefined) };
    this.slot.put(fx, 0.12, old);
  }
}
