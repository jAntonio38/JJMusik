// Cuánta calidad conserva el sonido desde el archivo hasta la salida, de 0 a 100.
// Es un CÁLCULO con lo que se sabe (archivo, conversiones, códec Bluetooth), no una medición.

export interface QualityInput {
  codec: string;
  lossless: boolean;
  /** bits por segundo */
  bitrate?: number;
  sampleRate?: number;
  channels?: number;
  /** Frecuencia a la que mezcla el sistema. */
  mixerRate?: number;
  eq: boolean;
  /** Mejora inteligente encendida. */
  enhance?: boolean;
  /** Velocidad distinta de 1×. */
  speed: boolean;
  /** Cambio de tono o sonido envolvente. */
  fx?: boolean;
  /** Volumen de JJMusik (0 a 1). */
  volume: number;
  bluetooth: boolean;
  /** Códec Bluetooth, si Android lo dice. */
  link?: { name: string; tier: "hi" | "good" | "basic"; quality?: string } | null;
}

export interface Loss {
  points: number;
  text: string;
  /** Cómo recuperarlo, si se puede. */
  tip?: string;
}

export interface Quality {
  score: number;
  word: "Excelente" | "Muy buena" | "Buena" | "Básica";
  losses: Loss[];
  /** Falta algún dato y se usó un valor típico. */
  estimated: boolean;
}

/** Cuánto rinde cada códec frente a MP3 con los mismos kbps. */
const POWER: Record<string, number> = { AAC: 1.25, Opus: 1.6, Vorbis: 1.25, WMA: 1, MP3: 1, "AC-3": 0.8, "E-AC-3": 1.1, "AC-4": 1.6 };
/** Puntos que se pierden según los kbps (equivalentes a MP3). */
const CURVE: [number, number][] = [
  [48, 58],
  [64, 50],
  [96, 41],
  [128, 32],
  [160, 24],
  [192, 17],
  [256, 10],
  [320, 6],
  [500, 4],
];

function lossyPoints(kbps: number) {
  if (kbps <= CURVE[0][0]) return CURVE[0][1];
  for (let i = 1; i < CURVE.length; i++) {
    const [x1, y1] = CURVE[i];
    if (kbps > x1) continue;
    const [x0, y0] = CURVE[i - 1];
    return y0 + ((kbps - x0) / (x1 - x0)) * (y1 - y0);
  }
  return CURVE[CURVE.length - 1][1];
}

const khz = (hz: number) => `${(hz / 1000).toFixed(hz % 1000 ? 1 : 0)} kHz`;

export const wordFor = (score: number): Quality["word"] => (score >= 95 ? "Excelente" : score >= 85 ? "Muy buena" : score >= 70 ? "Buena" : "Básica");

/** Devuelve null si el archivo no dice lo suficiente para calcularlo. */
export function audioQuality(q: QualityInput): Quality | null {
  const losses: Loss[] = [];
  let estimated = false;
  const lose = (points: number, text: string, tip?: string) => void losses.push({ points: Math.round(points), text, tip });

  if (!q.lossless) {
    if (!q.bitrate) return null;
    const kbps = q.bitrate / 1000;
    lose(
      lossyPoints(kbps * (POWER[q.codec] ?? 1)),
      `${q.codec} a ${Math.round(kbps)} kbps: es un formato comprimido`,
      kbps < 200 ? "Busca la canción en FLAC o a 256–320 kbps" : "Solo mejoraría con un archivo FLAC o ALAC",
    );
  }
  if (q.channels && q.channels > 2) lose(3, "Los canales se mezclan a estéreo");
  if (q.sampleRate && q.mixerRate && Math.abs(q.sampleRate - q.mixerRate) > 1)
    lose(q.sampleRate > q.mixerRate ? 4 : 2, `El sistema convierte de ${khz(q.sampleRate)} a ${khz(q.mixerRate)}`, "Es normal en Android; casi no se nota");
  if (q.speed) lose(8, "La velocidad no es 1×", "Vuelve a 1× en el menú «···»");
  if (q.fx) lose(8, "Hay un efecto de tono o 3D", "Es a tu gusto; quítalo en «EQ» para oír el original");
  if (q.eq) lose(4, "El ecualizador cambia el sonido", "Es a tu gusto; apágalo para oír el original");
  // Aunque se oiga mejor, ya no es el sonido original: el medidor lo dice tal cual.
  if (q.enhance) lose(3, "La Mejora inteligente ajusta el sonido", "Suele oírse mejor; apágala en «EQ» para oír el original");
  if (q.volume < 0.995) lose(q.volume < 0.4 ? 5 : 2, `El volumen de JJMusik está al ${Math.round(q.volume * 100)} %`, "Súbelo al 100 % y baja con los botones del teléfono");
  if (q.bluetooth) {
    if (!q.link) {
      estimated = true;
      lose(10, "Bluetooth comprime el sonido al enviarlo", "Da permiso abajo para ver qué códec usan tus audífonos");
    } else {
      const { name, tier, quality } = q.link;
      const pts = name === "LDAC" ? (/990/.test(quality ?? "") ? 3 : /660/.test(quality ?? "") ? 5 : 7) : tier === "hi" ? 5 : tier === "good" ? 9 : 15;
      lose(
        pts,
        `Bluetooth con ${name}${quality ? `, ${quality}` : ""}`,
        tier === "basic" ? "Activa AAC, aptX o LDAC en los ajustes Bluetooth, si tus audífonos lo tienen" : "Con cable no habría compresión",
      );
    }
  }
  const real = losses.filter((l) => l.points > 0).sort((a, b) => b.points - a.points);
  const score = Math.max(5, 100 - real.reduce((s, l) => s + l.points, 0));
  return { score, word: wordFor(score), losses: real, estimated };
}
