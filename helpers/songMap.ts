// El «mapa» de una canción: qué tan fuerte suena cada nota (de grave a aguda) a lo largo del tiempo.
// Se calcula en el trabajador, con la canción ya decodificada.

export const MAP_COLS = 260;
export const MAP_ROWS = 84;
export const MAP_LOW = 30;
export const MAP_HIGH = 20_000;

export interface SongMap {
  cols: number;
  rows: number;
  /** De 0 (silencio) a 255, por columnas de tiempo y de grave a agudo. */
  cells: Uint8Array;
  duration: number;
  /** Hasta qué frecuencia llega el sonido (Hz). */
  top: number;
  /** Pico más alto y cuántas veces toca el máximo (posible distorsión). */
  peak: number;
  clips: number;
}

const SIZE = 4096;
let tables: { cos: Float32Array; sin: Float32Array; win: Float32Array } | null = null;
function fft(re: Float32Array, im: Float32Array) {
  const { cos, sin } = tables!;
  for (let i = 1, j = 0; i < SIZE; i++) {
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = re[i];
      re[i] = re[j];
      re[j] = a;
      const b = im[i];
      im[i] = im[j];
      im[j] = b;
    }
  }
  for (let size = 2; size <= SIZE; size <<= 1) {
    const half = size >> 1;
    const step = SIZE / size;
    for (let i = 0; i < SIZE; i += size)
      for (let k = 0; k < half; k++) {
        const c = cos[k * step];
        const s = sin[k * step];
        const p = i + k;
        const q = p + half;
        const xr = re[q] * c - im[q] * s;
        const xi = re[q] * s + im[q] * c;
        re[q] = re[p] - xr;
        im[q] = im[p] - xi;
        re[p] += xr;
        im[p] += xi;
      }
  }
}

/** Hz de cada fila: escala como la oye el oído, por octavas. */
export const rowHz = (r: number, rows = MAP_ROWS) => MAP_LOW * (MAP_HIGH / MAP_LOW) ** (r / rows);

export function songMap(channels: Float32Array[], rate: number): SongMap {
  tables ??= {
    cos: Float32Array.from({ length: SIZE / 2 }, (_, i) => Math.cos((2 * Math.PI * i) / SIZE)),
    sin: Float32Array.from({ length: SIZE / 2 }, (_, i) => -Math.sin((2 * Math.PI * i) / SIZE)),
    win: Float32Array.from({ length: SIZE }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE)),
  };
  const [l, r = l] = channels;
  const len = l.length;
  const cells = new Uint8Array(MAP_COLS * MAP_ROWS);
  const total = new Float64Array(SIZE / 2);
  const hz = rate / SIZE;
  const edges = Array.from({ length: MAP_ROWS + 1 }, (_, i) => rowHz(i) / hz);
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  const pow = new Float32Array(SIZE / 2);
  const PER = 3;
  for (let c = 0; c < MAP_COLS; c++) {
    pow.fill(0);
    // Tres fotos por columna: no se pierde un golpe corto.
    for (let k = 0; k < PER; k++) {
      const at = Math.max(0, Math.min(len - SIZE, Math.floor(((c + (k + 0.5) / PER) / MAP_COLS) * len) - SIZE / 2));
      for (let i = 0; i < SIZE; i++) {
        re[i] = (l[at + i] || 0) * tables.win[i];
        im[i] = (r[at + i] || 0) * tables.win[i];
      }
      fft(re, im);
      for (let i = 1; i < SIZE / 2; i++) {
        const e = re[i] ** 2 + im[i] ** 2 + re[SIZE - i] ** 2 + im[SIZE - i] ** 2;
        if (e > pow[i]) pow[i] = e;
        total[i] += e;
      }
    }
    for (let y = 0; y < MAP_ROWS; y++) {
      const a = Math.max(1, Math.floor(edges[y]));
      const b = Math.max(a + 1, Math.min(SIZE / 2, Math.ceil(edges[y + 1])));
      let e = 0;
      for (let i = a; i < b; i++) if (pow[i] > e) e = pow[i];
      // Los agudos llevan menos energía por naturaleza: se levantan 3 dB por octava para verlos.
      const db = 10 * Math.log10(e + 1e-9) + 3 * Math.log2(rowHz(y) / 1000);
      cells[c * MAP_ROWS + y] = Math.max(0, Math.min(255, Math.round(((db + 18) / 78) * 255)));
    }
  }
  let peak = 0;
  let clips = 0;
  for (const ch of channels) {
    let run = 0;
    for (let i = 0; i < ch.length; i++) {
      const v = Math.abs(ch[i]);
      if (v > peak) peak = v;
      // Varias muestras seguidas pegadas al máximo: ahí la onda va cortada.
      if (v >= 0.9995) {
        if (++run === 3) clips++;
      } else run = 0;
    }
  }
  const at = (f: number) => {
    const i = Math.round(f / hz);
    return 10 * Math.log10((total[i] || 0) + (total[i + 1] || 0) + (total[i + 2] || 0) + 1e-12);
  };
  const ref = Math.max(...[2000, 3000, 4000, 5000].map(at));
  let top = Math.min(20_000, rate / 2 - 300);
  while (top > 3000 && at(top) < ref - 62) top -= 250;
  return { cols: MAP_COLS, rows: MAP_ROWS, cells, duration: len / rate, top, peak, clips };
}

/** Qué dice el mapa sobre el archivo, sin afirmar más de lo que se puede saber. */
export function readMap(m: SongMap, lossless: boolean, sampleRate?: number): string {
  const k = `${(m.top / 1000).toFixed(1).replace(".", ",").replace(",0", "")} kHz`;
  if (m.top >= 19_500) return "Tiene agudos hasta el límite de lo que se oye.";
  if (lossless && m.top <= 17_000 && (sampleRate ?? 44_100) >= 40_000)
    return `Llega hasta ${k}. Es raro en un archivo sin pérdida: quizá se hizo a partir de un MP3 o de un video.`;
  if (m.top <= 16_500) return `Llega hasta ${k}: lo normal en un archivo comprimido o bajado de un video.`;
  return `Llega hasta ${k}: muy buen detalle en los agudos.`;
}
