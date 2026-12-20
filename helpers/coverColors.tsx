/** Picks two vivid colors from a cover image (as hsl() strings), or null. */
export async function getCoverColors(
  url: string,
): Promise<[string, string] | null> {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const size = 24;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    const BUCKETS = 12;
    const weight = new Array<number>(BUCKETS).fill(0);
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const d = max - min;
      const s = max === 0 ? 0 : d / max;
      if (s < 0.25 || max < 0.2) continue;
      let h = 0;
      if (d !== 0) {
        if (max === r) h = ((g - b) / d) % 6;
        else if (max === g) h = (b - r) / d + 2;
        else h = (r - g) / d + 4;
      }
      h = (h * 60 + 360) % 360;
      weight[Math.floor(h / (360 / BUCKETS)) % BUCKETS] += s * max;
    }
    const order = weight
      .map((w, i) => ({ w, i }))
      .sort((a, b) => b.w - a.w);
    if (order[0].w === 0) return null;
    const hue = (i: number) => (i + 0.5) * (360 / BUCKETS);
    const h1 = hue(order[0].i);
    const second = order.find(
      (o) =>
        o.w > 0 &&
        Math.min(
          Math.abs(o.i - order[0].i),
          BUCKETS - Math.abs(o.i - order[0].i),
        ) >= 2,
    );
    const h2 = second ? hue(second.i) : (h1 + 45) % 360;
    return [`hsl(${h1}, 88%, 62%)`, `hsl(${h2}, 85%, 58%)`];
  } catch {
    return null;
  }
}

export interface CoverPalette {
  /** Soft, light tint (top of the ambient gradient). */
  light: string;
  /** Mid tone. */
  mid: string;
  /** Almost black, tinted. */
  deep: string;
  /** Rich, dark color (bottom of the ambient gradient). */
  base: string;
  /** Bright color for text and controls. */
  accent: string;
  /** A second bright color (another hue of the cover). */
  accent2: string;
  hue: number;
}

/** A full palette from a cover: the main hue and its light/dark versions. */
export async function getCoverPalette(url: string): Promise<CoverPalette | null> {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const size = 32;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, size, size);
    const { data } = ctx.getImageData(0, 0, size, size);

    const BUCKETS = 24;
    const weight = new Array<number>(BUCKETS).fill(0);
    const satSum = new Array<number>(BUCKETS).fill(0);
    let lumSum = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] / 255;
      const g = data[i + 1] / 255;
      const b = data[i + 2] / 255;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const d = max - min;
      lumSum += (max + min) / 2;
      n += 1;
      const s = max === 0 ? 0 : d / max;
      if (s < 0.18 || max < 0.15) continue;
      let h = 0;
      if (max === r) h = ((g - b) / d) % 6;
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h = (h * 60 + 360) % 360;
      const k = Math.floor(h / (360 / BUCKETS)) % BUCKETS;
      const w = s * max;
      weight[k] += w;
      satSum[k] += s * w;
    }
    const order = weight.map((w, i) => ({ w, i })).sort((a, b) => b.w - a.w);
    const total = weight.reduce((a, b) => a + b, 0);
    const avgLum = n ? lumSum / n : 0.5;
    // Mostly black & white covers get a warm, quiet tint.
    const colorful = total > n * 0.04;
    const hueOf = (i: number) => Math.round((i + 0.5) * (360 / BUCKETS));
    const hue = colorful ? hueOf(order[0].i) : 28;
    const sat = colorful
      ? Math.round(Math.min(95, Math.max(45, (satSum[order[0].i] / order[0].w) * 100)))
      : 22;
    const second = order.find(
      (o) =>
        o.w > total * 0.08 &&
        Math.min(Math.abs(o.i - order[0].i), BUCKETS - Math.abs(o.i - order[0].i)) >= 3,
    );
    const hue2 = second ? hueOf(second.i) : (hue + 35) % 360;
    const lightL = Math.round(84 + Math.min(8, avgLum * 8));
    return {
      hue,
      light: `hsl(${hue}, ${Math.min(70, sat)}%, ${lightL}%)`,
      mid: `hsl(${hue}, ${Math.round(sat * 0.55)}%, 42%)`,
      deep: `hsl(${hue}, ${Math.min(30, sat)}%, 7%)`,
      base: `hsl(${hue}, ${Math.min(85, sat)}%, 30%)`,
      accent: `hsl(${hue}, ${Math.max(70, sat)}%, 72%)`,
      accent2: `hsl(${hue2}, ${Math.max(65, sat)}%, 64%)`,
    };
  } catch {
    return null;
  }
}