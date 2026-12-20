export const TARGET_LANGS = [
  { code: "es", label: "Español" },
  { code: "en", label: "English" },
  { code: "pt", label: "Português" },
  { code: "fr", label: "Français" },
  { code: "it", label: "Italiano" },
  { code: "de", label: "Deutsch" },
  { code: "ja", label: "日本語" },
  { code: "ko", label: "한국어" },
];

export class TranslateError extends Error {
  constructor(public reason: "quota" | "network" | "same") {
    super(reason);
  }
}

interface OnDeviceTranslator {
  translate(text: string): Promise<string>;
}
interface TranslatorStatic {
  create(o: { sourceLanguage: string; targetLanguage: string }): Promise<OnDeviceTranslator>;
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<string>;
}
interface DetectorStatic {
  create(): Promise<{
    detect(text: string): Promise<{ detectedLanguage: string; confidence: number }[]>;
  }>;
}

/** Chrome's on-device translator, only when its language pack is already installed. */
async function tryOnDevice(
  sample: string,
  target: string,
): Promise<OnDeviceTranslator | null> {
  const g = globalThis as unknown as {
    Translator?: TranslatorStatic;
    LanguageDetector?: DetectorStatic;
  };
  if (!g.Translator || !g.LanguageDetector) return null;
  try {
    const detector = await g.LanguageDetector.create();
    const [best] = await detector.detect(sample);
    if (!best || best.confidence < 0.5) return null;
    if (best.detectedLanguage === target) throw new TranslateError("same");
    const pair = { sourceLanguage: best.detectedLanguage, targetLanguage: target };
    if ((await g.Translator.availability(pair)) !== "available") return null;
    return await g.Translator.create(pair);
  } catch (e) {
    if (e instanceof TranslateError) throw e;
    return null;
  }
}

const decodeEntities = (s: string) => {
  const t = document.createElement("textarea");
  t.innerHTML = s;
  return t.value;
};

async function myMemory(text: string, target: string, email?: string): Promise<string> {
  const p = new URLSearchParams({ q: text, langpair: `Autodetect|${target}` });
  if (email) p.set("de", email);
  let res: Response;
  try {
    res = await fetch(`https://api.mymemory.translated.net/get?${p}`);
  } catch {
    throw new TranslateError("network");
  }
  if (res.status === 429) throw new TranslateError("quota");
  if (!res.ok) throw new TranslateError("network");
  const data = (await res.json()) as {
    responseData?: { translatedText?: string };
    responseStatus?: number | string;
  };
  const out = data.responseData?.translatedText ?? "";
  if (/MYMEMORY WARNING/i.test(out) || Number(data.responseStatus) === 429) {
    throw new TranslateError("quota");
  }
  if (Number(data.responseStatus) !== 200) throw new TranslateError("network");
  return decodeEntities(out);
}

const byteLength = (s: string) => new TextEncoder().encode(s).length;

/**
 * Translates each line (keeping positions). Uses Chrome's on-device translator when
 * available, otherwise the free MyMemory API.
 */
export async function translateLines(
  lines: string[],
  o: {
    target: string;
    email?: string;
    onProgress?: (done: number, total: number) => void;
  },
): Promise<string[]> {
  const items = lines
    .map((t, i) => ({ t: t.trim(), i }))
    .filter((x) => x.t && x.t !== "♪");
  const out = lines.map(() => "");
  const total = items.length;
  let done = 0;
  o.onProgress?.(0, total);
  if (total === 0) return out;

  const onDevice = await tryOnDevice(
    items.slice(0, 8).map((x) => x.t).join("\n"),
    o.target,
  );

  if (onDevice) {
    for (const x of items) {
      out[x.i] = await onDevice.translate(x.t);
      o.onProgress?.(++done, total);
    }
    return out;
  }

  // Chunks give the free service context (better language detection, fewer requests).
  const chunks: { t: string; i: number }[][] = [];
  let cur: { t: string; i: number }[] = [];
  let size = 0;
  for (const x of items) {
    const b = byteLength(x.t) + 1;
    if (size + b > 420 && cur.length) {
      chunks.push(cur);
      cur = [];
      size = 0;
    }
    cur.push(x);
    size += b;
  }
  if (cur.length) chunks.push(cur);

  for (const chunk of chunks) {
    const batch = await myMemory(chunk.map((x) => x.t).join("\n"), o.target, o.email);
    const parts = batch.split(/\r?\n/);
    if (parts.length === chunk.length) {
      chunk.forEach((x, k) => {
        out[x.i] = parts[k].trim();
      });
    } else {
      // The service merged or split lines: redo this chunk line by line.
      for (const x of chunk) out[x.i] = await myMemory(x.t, o.target, o.email);
    }
    done += chunk.length;
    o.onProgress?.(done, total);
  }
  return out;
}