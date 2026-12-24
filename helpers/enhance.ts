// «Mejora inteligente»: mide cada canción (volumen real, equilibrio de graves y agudos, hasta dónde
// llegan los agudos) y calcula un ajuste suave a su medida. No inventa sonido que no está.

export interface SoundProfile {
  /** Volumen percibido (LUFS, norma BS.1770: la que usan YouTube y Spotify). */
  lufs: number;
  /** Pico más alto, en dB. */
  peak: number;
  /** Energía por octava frente a los medios, en dB: graves, medios-graves, presencia y brillo. */
  bass: number;
  mud: number;
  presence: number;
  air: number;
  /** Hasta qué frecuencia hay sonido (Hz). 0 si no se pudo saber. */
  top: number;
}

export type Strength = "suave" | "media" | "fuerte";
const FORCE: Record<Strength, number> = { suave: 0.6, media: 1, fuerte: 1.45 };

export interface Recipe {
  /** Todo en dB, menos `spark` (0 a 1): armónicos suaves para canciones sin agudos. */
  gain: number;
  bass: number;
  mud: number;
  presence: number;
  air: number;
  spark: number;
}
export const NEUTRAL: Recipe = { gain: 0, bass: 0, mud: 0, presence: 0, air: 0, spark: 0 };

/** Un volumen parejo y cómodo: ni aplastado ni bajito. */
export const TARGET_LUFS = -12;
/** Cómo se reparte la energía en música bien mezclada (dB por octava, frente a 500–1500 Hz). */
const USUAL = { bass: 5, mud: 3, presence: -4, air: -10 };
/** Diferencias normales entre estilos: dentro de este margen no se toca nada. */
const ROOM = { bass: 4.5, mud: 3, presence: 3, air: 4 };

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const r1 = (x: number) => Math.round(x * 10) / 10 + 0;

export function recipeFor(p: SoundProfile, strength: Strength): Recipe {
  const f = FORCE[strength];
  const fix = (k: keyof typeof USUAL, down: number, up: number) => {
    const d = p[k] - USUAL[k];
    const over = Math.sign(d) * Math.max(0, Math.abs(d) - ROOM[k]);
    return r1(clamp(-over * 0.5, -down, up) * f);
  };
  // Con los agudos recortados (videos comprimidos) subir mucho ahí solo trae siseo.
  const dull = p.top > 0 && p.top < 16_800;
  const airUp = p.top > 0 && p.top < 12_000 ? 1 : 3;
  return {
    // Subir mucho una canción bajita levanta también su ruido: con tope.
    // Y si ya tiene picos altos, sube menos: así el limitador no aplasta los golpes.
    gain: r1(clamp(TARGET_LUFS - p.lufs, -9, Math.max(0, Math.min(7, 3 - p.peak)))),
    bass: fix("bass", 2.5, 3),
    mud: fix("mud", 3, 1.5),
    presence: fix("presence", 2, 2.5),
    air: fix("air", 2, airUp),
    spark: dull && p.top >= 9_000 ? r1(0.5 * f) : 0,
  };
}

/** Lo que se le hizo a la canción, en palabras. */
export function describeRecipe(r: Recipe): string[] {
  const out: string[] = [];
  const n = (x: number) => Math.abs(x).toFixed(1).replace(".", ",").replace(",0", "");
  if (r.gain >= 1.5) out.push(`Volumen +${n(r.gain)} dB`);
  else if (r.gain <= -1.5) out.push(`Volumen −${n(r.gain)} dB`);
  if (r.bass >= 0.5) out.push("Más graves");
  else if (r.bass <= -0.5) out.push("Graves más controlados");
  if (r.mud <= -0.5) out.push("Menos retumbe");
  else if (r.mud >= 0.5) out.push("Más cuerpo");
  if (r.presence >= 0.5) out.push("Voz más clara");
  else if (r.presence <= -0.5) out.push("Voz menos áspera");
  if (r.air >= 0.5 || r.spark > 0) out.push("Más brillo");
  else if (r.air <= -0.5) out.push("Agudos más suaves");
  return out;
}

// ---- Medir
type Biquad = [number, number, number, number, number];
/** Filtros de la norma BS.1770 para cualquier frecuencia de muestreo. */
function kFilters(rate: number): [Biquad, Biquad] {
  let k = Math.tan((Math.PI * 1681.974450955533) / rate);
  let q = 0.7071752369554196;
  const vh = 10 ** (3.999843853973347 / 20);
  const vb = vh ** 0.4996667741545416;
  let a0 = 1 + k / q + k * k;
  const shelf: Biquad = [(vh + (vb * k) / q + k * k) / a0, (2 * (k * k - vh)) / a0, (vh - (vb * k) / q + k * k) / a0, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0];
  k = Math.tan((Math.PI * 38.13547087602444) / rate);
  q = 0.5003270373238773;
  a0 = 1 + k / q + k * k;
  return [shelf, [1, -2, 1, (2 * (k * k - 1)) / a0, (1 - k / q + k * k) / a0]];
}

export function loudness(channels: Float32Array[], rate: number): number {
  const hop = Math.round(rate * 0.1);
  const n = Math.floor(channels[0].length / hop);
  const energy = new Float64Array(n);
  const [s, h] = kFilters(rate);
  for (const x of channels) {
    let a1 = 0, a2 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) {
      let e = 0;
      for (let k = i * hop; k < (i + 1) * hop; k++) {
        const v = x[k];
        const y = s[0] * v + a1;
        a1 = s[1] * v - s[3] * y + a2;
        a2 = s[2] * v - s[4] * y;
        const z = h[0] * y + b1;
        b1 = h[1] * y - h[3] * z + b2;
        b2 = h[2] * y - h[4] * z;
        e += z * z;
      }
      energy[i] += e / hop;
    }
  }
  // Ventanas de 400 ms; el silencio y las partes muy bajas no cuentan.
  const blocks: number[] = [];
  for (let i = 0; i + 4 <= n; i++) blocks.push((energy[i] + energy[i + 1] + energy[i + 2] + energy[i + 3]) / 4);
  const db = (e: number) => -0.691 + 10 * Math.log10(e + 1e-12);
  const mean = (l: number[]) => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);
  const loud = blocks.filter((e) => db(e) > -70);
  if (!loud.length) return -70;
  const gate = db(mean(loud)) - 10;
  return db(mean(loud.filter((e) => db(e) > gate)));
}

const SIZE = 4096;
function spectrum(channels: Float32Array[], rate: number): Float64Array {
  const cos = new Float32Array(SIZE / 2);
  const sin = new Float32Array(SIZE / 2);
  for (let i = 0; i < SIZE / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / SIZE);
    sin[i] = -Math.sin((2 * Math.PI * i) / SIZE);
  }
  const win = Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
  const sum = new Float64Array(SIZE / 2);
  const len = channels[0].length;
  // Unas 700 fotos repartidas por la canción bastan para conocer su equilibrio.
  const hop = Math.max(SIZE, Math.floor(len / 700));
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  void rate;
  for (let at = 0; at + SIZE <= len; at += hop) {
    const [l, r = l] = channels;
    // Dos canales de una vez: uno en la parte real y otro en la imaginaria.
    for (let i = 0; i < SIZE; i++) {
      re[i] = l[at + i] * win[i];
      im[i] = r[at + i] * win[i];
    }
    for (let i = 1, j = 0; i < SIZE; i++) {
      let bit = SIZE >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    for (let size = 2; size <= SIZE; size <<= 1) {
      const half = size >> 1;
      const step = SIZE / size;
      for (let i = 0; i < SIZE; i += size)
        for (let k = 0; k < half; k++) {
          const c = cos[k * step], s = sin[k * step];
          const p = i + k, q = p + half;
          const xr = re[q] * c - im[q] * s, xi = re[q] * s + im[q] * c;
          re[q] = re[p] - xr;
          im[q] = im[p] - xi;
          re[p] += xr;
          im[p] += xi;
        }
    }
    for (let i = 1; i < SIZE / 2; i++) sum[i] += re[i] ** 2 + im[i] ** 2 + re[SIZE - i] ** 2 + im[SIZE - i] ** 2;
  }
  return sum;
}

/** Devuelve null si la canción es casi puro silencio. */
export function measure(channels: Float32Array[], rate: number): SoundProfile | null {
  const lufs = loudness(channels, rate);
  if (lufs <= -60) return null;
  let peak = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) if (c[i] > peak) peak = c[i]; else if (-c[i] > peak) peak = -c[i];
  const sum = spectrum(channels, rate);
  const hz = rate / SIZE;
  /** Energía media por octava: así un ruido rosa daría lo mismo en todas. */
  const band = (a: number, b: number) => {
    let s = 0;
    for (let i = Math.max(1, Math.round(a / hz)); i <= Math.min(sum.length - 1, Math.round(b / hz)); i++) s += sum[i];
    return 10 * Math.log10(s / Math.log2(b / a) + 1e-9);
  };
  const mid = band(500, 1500);
  // Hasta dónde llegan los agudos: donde el sonido cae de golpe al fondo.
  let top = 0;
  if (rate >= 40_000) {
    const at = (f: number) => 10 * Math.log10(sum[Math.round(f / hz)] + sum[Math.round(f / hz) + 1] + sum[Math.round(f / hz) + 2] + 1e-12);
    const ref = Math.max(...[2000, 3000, 4000, 5000].map(at));
    top = 20_000;
    while (top > 4000 && at(top) < ref - 62) top -= 250;
  }
  const o = (x: number) => Math.round((x - mid) * 10) / 10;
  return {
    lufs: Math.round(lufs * 10) / 10,
    peak: Math.round(20 * Math.log10(peak + 1e-6) * 10) / 10,
    bass: o(band(45, 120)),
    mud: o(band(180, 400)),
    presence: o(band(2000, 5000)),
    air: o(band(6000, rate >= 40_000 ? 12_000 : 10_000)),
    top,
  };
}

// ---- Guardado: medir una canción lleva un par de segundos, así que se hace una sola vez
const ON_KEY = "jjmusik-mejora";
const SEEN_KEY = "jjmusik-mejora-medidas";
export interface EnhanceSettings {
  on: boolean;
  strength: Strength;
}
export function readEnhance(): EnhanceSettings {
  try {
    const v = JSON.parse(localStorage.getItem(ON_KEY) ?? "{}") as Partial<EnhanceSettings>;
    return { on: v.on === true, strength: v.strength && v.strength in FORCE ? v.strength : "media" };
  } catch {
    return { on: false, strength: "media" };
  }
}
export function saveEnhance(s: EnhanceSettings) {
  try {
    localStorage.setItem(ON_KEY, JSON.stringify(s));
  } catch {
    // Valdrá hasta cerrar la app.
  }
}

const FIELDS = ["lufs", "peak", "bass", "mud", "presence", "air", "top"] as const;
let seen: Record<string, number[]> | null = null;
const cache = () => {
  if (seen) return seen;
  try {
    const v: unknown = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "{}");
    seen = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, number[]>) : {};
  } catch {
    seen = {};
  }
  return seen;
};
export function profileOf(id: string): SoundProfile | null {
  const v = cache()[id];
  if (!Array.isArray(v) || v.length !== FIELDS.length || !v.every((x) => Number.isFinite(x))) return null;
  return Object.fromEntries(FIELDS.map((k, i) => [k, v[i]])) as unknown as SoundProfile;
}
export function rememberProfile(id: string, p: SoundProfile) {
  const all = cache();
  delete all[id];
  all[id] = FIELDS.map((k) => p[k]);
  // Las más antiguas se olvidan: así nunca llena el espacio de la app.
  const ids = Object.keys(all);
  for (const old of ids.slice(0, Math.max(0, ids.length - 4000))) delete all[old];
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify(all));
  } catch {
    // Se medirá otra vez.
  }
}
