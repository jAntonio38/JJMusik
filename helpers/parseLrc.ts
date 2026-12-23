export interface LyricLine {
  time: number;
  text: string;
}

export interface Lyrics {
  /** Timed lines (synced lyrics). */
  lines?: LyricLine[];
  /** Plain text, when there is no timing. */
  plain?: string;
  source: "archivo" | "lrc" | "lrclib";
  /** Translations by language code, aligned with `lines` (or with `plain` split by line breaks). */
  translations?: Record<string, string[]>;
  /** Ajuste del usuario en ms: + la letra sale más tarde. Se guarda con la canción. */
  shift?: number;
}

const TIME_TAG = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

/** Tiempos por palabra del formato ampliado («<00:12.30>»): no se usan, pero tampoco deben verse. */
const WORD_TAG = /<\d{1,3}:\d{2}(?:[.:]\d{1,3})?>/g;

/** «[offset:250]»: milisegundos que hay que adelantar toda la letra (negativo = atrasar). */
const OFFSET_TAG = /^\s*\[offset:\s*([+-]?\d{1,5})\s*\]/im;

/** Segundo de la canción que se está oyendo, sin contar lo que tarda el sonido en salir. */
export const heardTime = (position: number, delayMs: number, rate: number, shiftMs: number) =>
  position - (delayMs / 1000) * rate - shiftMs / 1000;

/** Línea que toca en ese segundo (-1 antes de la primera). */
export function lyricIndex(lines: LyricLine[], t: number): number {
  let lo = 0;
  let hi = lines.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    // 30 ms de margen: medio cuadro antes no se nota y evita que tocar una línea marque la anterior.
    if (lines[mid].time <= t + 0.03) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

/** Parses LRC text ("[01:23.45] line"). Returns null when it has no timing. */
export function parseLrc(text: string): LyricLine[] | null {
  const lines: LyricLine[] = [];
  const offset = Number(text.match(OFFSET_TAG)?.[1] ?? 0) / 1000;
  for (const raw of text.split(/\r?\n/)) {
    const tags = Array.from(raw.matchAll(TIME_TAG));
    if (tags.length === 0) continue;
    const content = raw.replace(TIME_TAG, "").replace(WORD_TAG, "").replace(/\s+/g, " ").trim();
    for (const m of tags) {
      const frac = m[3] ? Number(m[3].padEnd(3, "0").slice(0, 3)) / 1000 : 0;
      lines.push({
        time: Math.max(0, Number(m[1]) * 60 + Number(m[2]) + frac - offset),
        text: content,
      });
    }
  }
  if (lines.length < 2) return null;
  return lines.sort((a, b) => a.time - b.time);
}

export function lyricsFromText(
  text: string,
  source: Lyrics["source"],
): Lyrics | null {
  const lines = parseLrc(text);
  if (lines) return { lines, source };
  const plain = text.replace(/\r\n/g, "\n").trim();
  return plain ? { plain, source } : null;
}