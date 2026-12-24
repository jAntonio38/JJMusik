// La cadena de sonido de la «Mejora inteligente». Apagada no existe: el sonido va directo, idéntico.
import { NEUTRAL, type Recipe } from "./enhance";

const db = (x: number) => 10 ** (x / 20);
/** Umbral del limitador, y lo que el compresor del navegador sube por su cuenta (se descuenta). */
const LIMIT = -2;
const RATIO = 20;
const MAKEUP = 0.6 * (-LIMIT - -LIMIT / RATIO);

export class EnhanceChain {
  /** Volumen de la canción que suena y de la que se va en una transición: cada una con el suyo. */
  readonly level: GainNode;
  readonly tailLevel: GainNode;
  private dry: GainNode;
  private nodes: { input: GainNode; low: BiquadFilterNode; mud: BiquadFilterNode; presence: BiquadFilterNode; air: BiquadFilterNode; spark: GainNode; wet: GainNode } | null = null;
  private off = 0;
  private recipe: Recipe = NEUTRAL;
  private on = false;
  private from: AudioNode;
  private to: AudioNode;
  private ctx: BaseAudioContext;

  constructor(ctx: BaseAudioContext, from: AudioNode, to: AudioNode) {
    this.ctx = ctx;
    this.from = from;
    this.to = to;
    this.level = ctx.createGain();
    this.tailLevel = ctx.createGain();
    this.dry = ctx.createGain();
    from.connect(this.dry);
    this.dry.connect(to);
  }

  private build() {
    const c = this.ctx;
    const filter = (type: BiquadFilterType, f: number, q: number) => {
      const n = c.createBiquadFilter();
      n.type = type;
      n.frequency.value = f;
      n.Q.value = q;
      return n;
    };
    const input = c.createGain();
    const low = filter("lowshelf", 95, 0.7);
    const mud = filter("peaking", 270, 0.9);
    const presence = filter("peaking", 3000, 0.7);
    const air = filter("highshelf", 8000, 0.7);
    // Brillo: armónicos muy suaves de lo que hay entre 4 y 8 kHz, solo por encima de los 9.
    const pick = filter("bandpass", 5600, 0.8);
    const shape = c.createWaveShaper();
    shape.curve = Float32Array.from({ length: 1025 }, (_, i) => {
      const x = (i / 512 - 1) * 3;
      return Math.tanh(x + 0.25) - Math.tanh(0.25);
    });
    shape.oversample = "2x";
    const only = filter("highpass", 9000, 0.7);
    const spark = c.createGain();
    spark.gain.value = 0;
    const guard = c.createDynamicsCompressor();
    guard.threshold.value = LIMIT;
    guard.ratio.value = RATIO;
    guard.knee.value = 0;
    guard.attack.value = 0.002;
    guard.release.value = 0.14;
    const wet = c.createGain();
    wet.gain.value = 0;
    input.connect(low).connect(mud).connect(presence).connect(air).connect(guard);
    presence.connect(pick).connect(shape).connect(only).connect(spark).connect(guard);
    guard.connect(wet);
    this.nodes = { input, low, mud, presence, air, spark, wet };
  }

  private ramp(p: AudioParam, to: number, secs: number) {
    const t = this.ctx.currentTime;
    // cancelAndHold no está en todos los navegadores: se parte del valor de este instante.
    const now = p.value;
    p.cancelScheduledValues(t);
    p.setValueAtTime(now, t);
    p.linearRampToValueAtTime(to, t + Math.max(0.01, secs));
  }

  /** `recipe` null: apagada. `secs`: en cuánto se nota el cambio. */
  set(recipe: Recipe | null, secs: number) {
    window.clearTimeout(this.off);
    if (!recipe) {
      if (!this.on) return;
      this.on = false;
      this.recipe = NEUTRAL;
      this.ramp(this.level.gain, 1, secs);
      this.ramp(this.dry.gain, 1, secs);
      const n = this.nodes;
      if (!n) return;
      this.ramp(n.wet.gain, 0, secs);
      this.off = window.setTimeout(
        () => {
          this.from.disconnect(n.input);
          n.wet.disconnect();
          this.nodes = null;
        },
        secs * 1000 + 250,
      );
      return;
    }
    if (!this.nodes) this.build();
    const n = this.nodes!;
    if (!this.on) {
      this.on = true;
      this.from.connect(n.input);
      n.wet.connect(this.to);
      this.ramp(this.dry.gain, 0, secs);
      this.ramp(n.wet.gain, db(-MAKEUP), secs);
    }
    this.recipe = recipe;
    this.ramp(this.level.gain, db(recipe.gain), secs);
    this.ramp(n.low.gain, recipe.bass, secs);
    this.ramp(n.mud.gain, recipe.mud, secs);
    this.ramp(n.presence.gain, recipe.presence, secs);
    this.ramp(n.air.gain, recipe.air, secs);
    this.ramp(n.spark.gain, recipe.spark * 0.12, secs);
  }

  /** La canción actual pasa a ser la que se va: conserva su volumen. */
  handOver() {
    const g = this.tailLevel.gain;
    g.cancelScheduledValues(this.ctx.currentTime);
    g.setValueAtTime(this.on ? db(this.recipe.gain) : 1, this.ctx.currentTime);
  }

  get active() {
    return this.on;
  }
}
