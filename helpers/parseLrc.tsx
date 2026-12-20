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
}

const TIME_TAG = /\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

/** Parses LRC text ("[01:23.45] line"). Returns null when it has no timing. */
export function parseLrc(text: string): LyricLine[] | null {
  const lines: LyricLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const tags = Array.from(raw.matchAll(TIME_TAG));
    if (tags.length === 0) continue;
    const content = raw.replace(TIME_TAG, "").trim();
    for (const m of tags) {
      const frac = m[3] ? Number(m[3].padEnd(3, "0").slice(0, 3)) / 1000 : 0;
      lines.push({
        time: Number(m[1]) * 60 + Number(m[2]) + frac,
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