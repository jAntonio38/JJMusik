// Estilos de barra de los visualizadores Barras, Círculo y Carátula.
//
// Cada barra se pinta en su propio eje (el origen en su base, hacia arriba es «crecer»), así el
// mismo estilo sirve en línea recta y alrededor de un disco. Nada de sombras del lienzo: el brillo
// son trazos anchos y transparentes, que cuestan mucho menos en el teléfono.

export type BarStyleId =
  | "clasico" | "minimal" | "neon" | "retro" | "degradado" | "simetrico" | "elegante"
  | "vintage" | "sueno" | "esencia" | "espectro" | "medianoche" | "redondeadas" | "puntos";
export type BarMode = "bars" | "circle" | "cover";

export const BAR_STYLES: { id: BarStyleId; label: string; hint: string; in: BarMode[] }[] = [
  { id: "clasico", label: "Clásico", hint: "Colores de la portada", in: ["bars", "circle", "cover"] },
  { id: "minimal", label: "Minimalista", hint: "Pocas barras blancas", in: ["bars", "circle", "cover"] },
  { id: "neon", label: "Neón", hint: "Azul, morado y rosa", in: ["bars", "circle", "cover"] },
  { id: "retro", label: "Retro", hint: "Ámbar con picos", in: ["bars", "circle", "cover"] },
  { id: "degradado", label: "Degradado", hint: "Tubos de celeste a rosa", in: ["bars", "circle", "cover"] },
  { id: "simetrico", label: "Simétrico", hint: "Arriba y abajo", in: ["bars", "circle"] },
  { id: "elegante", label: "Elegante", hint: "Líneas finas", in: ["bars", "circle"] },
  { id: "vintage", label: "Vintage", hint: "Fuego con chispas", in: ["bars", "circle", "cover"] },
  { id: "sueno", label: "Sueño", hint: "Segmentos pastel", in: ["bars", "circle", "cover"] },
  { id: "esencia", label: "Esencia", hint: "Puntos que flotan", in: ["bars", "circle", "cover"] },
  { id: "espectro", label: "Espectro", hint: "Arcoíris", in: ["bars", "circle", "cover"] },
  { id: "medianoche", label: "Medianoche", hint: "Contornos rojos", in: ["bars", "circle", "cover"] },
  { id: "redondeadas", label: "Redondeadas", hint: "Gruesas, con un punto", in: ["bars", "circle", "cover"] },
  { id: "puntos", label: "Puntos", hint: "Matriz de colores", in: ["bars", "circle", "cover"] },
];

export const isBarMode = (m: string): m is BarMode => m === "bars" || m === "circle" || m === "cover";

// ---- El estilo elegido en cada visualizador
export const BAR_STYLE_KEY = "jjmusik-viz-estilos";
export type BarChoice = Record<BarMode, BarStyleId>;

export function parseBarChoice(raw: string | null): BarChoice {
  let v: Partial<Record<BarMode, unknown>> = {};
  try {
    const p: unknown = JSON.parse(raw ?? "{}");
    if (p && typeof p === "object") v = p;
  } catch {
    // Dato dañado: todo en Clásico.
  }
  const ok = (m: BarMode): BarStyleId => BAR_STYLES.find((s) => s.id === v[m] && s.in.includes(m))?.id ?? "clasico";
  return { bars: ok("bars"), circle: ok("circle"), cover: ok("cover") };
}

// ---- Color
type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;
const css = (c: RGB, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
function ramp(stops: string[], u: number): RGB {
  const x = Math.min(0.9999, Math.max(0, u)) * (stops.length - 1);
  const i = Math.floor(x);
  const a = hex(stops[i]);
  const b = hex(stops[i + 1]);
  return [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * (x - i)) as RGB;
}

const NEON = ["#1f8bff", "#5a4dff", "#a834ff", "#ff2fd0", "#ff2f7e"];
const DEGRADADO = ["#5fc8ff", "#8a9bff", "#b287ff", "#ff72f2", "#ff6fb0"];
const SUENO = ["#a88bff", "#d59bff", "#ffb3a7", "#ff7ec4", "#ff5fa8", "#8f5bff"];
const REDONDA = ["#ff1fe0", "#c44bff", "#8f63ff", "#5d8dff", "#27c4f2", "#17e0dc"];
const ARCO = ["#ff4a2f", "#ff9b1f", "#f3e52a", "#46e04a", "#1fd6d0", "#2f8dff", "#4b4dff", "#b04bff"];
/** Para dar la vuelta completa sin que se note dónde empieza. */
const ARCO_VUELTA = [...ARCO, "#ff3fa0", "#ff4a2f"];

interface Spec {
  /** Barras en línea (para 380 px de ancho) y alrededor de un disco. */
  n: number;
  ring: number;
  /** Ancho de la barra respecto a su espacio. */
  w: number;
  /** Los graves al centro en vez de a la izquierda. */
  center?: boolean;
  /** Cuánto se parece cada barra a sus vecinas (vueltas de suavizado). */
  smooth?: number;
  /** Parte del ancho que ocupa, dónde está la base y cuánto puede subir y bajar (de la altura). */
  span?: number;
  base: number;
  up: number;
  down: number;
  colors?: string[];
  /** Colores del resplandor, las ondas y las chispas. */
  tint: [string, string];
}

const SPECS: Record<Exclude<BarStyleId, "clasico">, Spec> = {
  minimal: { n: 15, ring: 40, w: 0.46, center: true, span: 0.62, base: 0.66, up: 0.44, down: 0, tint: ["#ffffff", "#b9b9c6"] },
  neon: { n: 46, ring: 96, w: 0.52, base: 0.68, up: 0.56, down: 0.2, colors: NEON, tint: ["#5a4dff", "#ff2fd0"] },
  retro: { n: 28, ring: 60, w: 0.84, smooth: 1, base: 0.86, up: 0.68, down: 0, tint: ["#ffab3d", "#ff7a1a"] },
  degradado: { n: 26, ring: 64, w: 0.7, smooth: 3, base: 0.8, up: 0.6, down: 0, colors: DEGRADADO, tint: ["#8a9bff", "#ff72f2"] },
  simetrico: { n: 33, ring: 80, w: 0.62, center: true, span: 0.94, base: 0.5, up: 0.4, down: 0.4, tint: ["#ffffff", "#9a9aa6"] },
  elegante: { n: 25, ring: 60, w: 0.2, center: true, span: 0.72, base: 0.5, up: 0.3, down: 0.3, tint: ["#ffffff", "#c9c9d6"] },
  vintage: { n: 44, ring: 90, w: 0.62, base: 0.68, up: 0.56, down: 0.2, tint: ["#ff8a1f", "#ff3b14"] },
  sueno: { n: 17, ring: 44, w: 0.8, base: 0.64, up: 0.52, down: 0.28, colors: SUENO, tint: ["#ff7ec4", "#8f5bff"] },
  esencia: { n: 15, ring: 40, w: 0.2, base: 0.5, up: 0.3, down: 0.3, tint: ["#ffffff", "#8c8c9a"] },
  espectro: { n: 38, ring: 84, w: 0.84, smooth: 1, base: 0.62, up: 0.5, down: 0.28, colors: ARCO, tint: ["#1fd6d0", "#b04bff"] },
  medianoche: { n: 26, ring: 56, w: 0.6, base: 0.8, up: 0.64, down: 0.14, tint: ["#ff2b3a", "#ff7a3a"] },
  redondeadas: { n: 10, ring: 28, w: 0.54, base: 0.76, up: 0.56, down: 0, colors: REDONDA, tint: ["#c44bff", "#27c4f2"] },
  puntos: { n: 44, ring: 72, w: 0.62, base: 0.6, up: 0.44, down: 0.24, colors: ARCO, tint: ["#b04bff", "#46e04a"] },
};

export const barTint = (id: BarStyleId): [string, string] | null => (id === "clasico" ? null : SPECS[id].tint);

/** Lo que hace falta de cada cuadro de música. */
export interface BarFrame {
  freq: Uint8Array;
  bass: number;
  pulse: number;
  beat: boolean;
  t: number;
  dt: number;
}

export type BarGeo =
  | { kind: "line"; w: number; h: number; dpr: number }
  /** `up`: hasta dónde pueden salir; `down`: hacia el centro (0 si hay un disco). `top`: graves arriba. */
  | { kind: "ring"; w: number; h: number; dpr: number; cx: number; cy: number; r: number; up: number; down: number; angle: number };

interface Spark { x: number; y: number; vx: number; vy: number; life: number; s: number }

/** Crea un pintor; guarda los picos, las chispas y los degradados entre cuadros. */
export function createBarPainter(g: CanvasRenderingContext2D) {
  const MAX = 160;
  const val = new Float32Array(MAX);
  const tmp = new Float32Array(MAX);
  const peak = new Float32Array(MAX);
  const slow = new Float32Array(MAX);
  let sparks: Spark[] = [];
  let last = "";
  let cache = new Map<string, unknown>();
  let flare = 0.68;
  let crest = 0.6;

  const keep = <T,>(key: string, make: () => T): T => {
    if (!cache.has(key)) cache.set(key, make());
    return cache.get(key) as T;
  };

  return (id: Exclude<BarStyleId, "clasico">, f: BarFrame, geo: BarGeo) => {
    const s = SPECS[id];
    const ring = geo.kind === "ring";
    const { w: W, h: H, dpr } = geo;
    // En pantalla completa horizontal caben más barras del mismo grueso.
    const n = ring ? s.ring : Math.max(6, Math.min(MAX - 1, Math.round(s.n * Math.min(2.4, Math.max(0.8, W / 380)) / (s.center ? 2 : 1)) * (s.center ? 2 : 1) + (s.center ? 1 : 0)));
    const key = `${id} ${geo.kind} ${n} ${Math.round(W)} ${Math.round(H)}`;
    if (key !== last) {
      last = key;
      cache = new Map();
      sparks = [];
      peak.fill(0);
      slow.fill(0);
    }

    // ---- Medidas
    const span = ring ? 0 : W * (s.span ?? 0.96);
    const step = ring ? (Math.PI * 2 * geo.r) / n : span / n;
    const bw = Math.max(1.2, step * s.w);
    const up = ring ? geo.up : H * s.up;
    const down = ring ? geo.down : H * s.down;
    const baseY = H * s.base;
    const x0 = (W - span) / 2 + step / 2;
    /** Coloca el origen en la base de la barra i, con «arriba» hacia donde crece. */
    const at = (i: number) => {
      if (!ring) {
        g.setTransform(dpr, 0, 0, dpr, dpr * (x0 + i * step), dpr * baseY);
        return;
      }
      const a = geo.angle + (i / n) * Math.PI * 2;
      const c = Math.cos(a);
      const q = Math.sin(a);
      g.setTransform(dpr * c, dpr * q, -dpr * q, dpr * c, dpr * (geo.cx + q * geo.r), dpr * (geo.cy - c * geo.r));
    };
    const flat = () => g.setTransform(dpr, 0, 0, dpr, 0, 0);
    /** Lugar de la barra en el espectro: 0 graves … 1 agudos. En el aro va en espejo, sin costura. */
    const place = (i: number) => (ring ? Math.abs(((i + n / 2) % n) - n / 2) / (n / 2) : s.center ? Math.abs(i - (n - 1) / 2) / ((n - 1) / 2) : i / (n - 1));

    // ---- Fuerza de cada barra
    const N = f.freq.length;
    for (let i = 0; i < n; i++) {
      const u = place(i);
      // Las dos primeras franjas (menos de 40 Hz) casi no traen música: dejarían un hueco en el centro.
      const lo = 2 + Math.floor(u ** 1.75 * N * 0.6);
      const hi = Math.max(lo + 1, 2 + Math.floor(Math.min(1, u + 1 / n) ** 1.75 * N * 0.6));
      let m = 0;
      let top = 0;
      for (let k = lo; k < hi && k < N; k++) {
        m += f.freq[k];
        if (f.freq[k] > top) top = f.freq[k];
      }
      // Los agudos traen menos fuerza: se compensan. Los graves empujan con cada golpe.
      const v = ((m / (hi - lo)) * 0.45 + top * 0.55) / 255;
      val[i] = (v * (0.86 + u * 0.75)) ** 1.3 * (1 + f.pulse * 0.26 * (1 - u * 0.7));
    }
    const near = (i: number, d: number) => (ring ? val[(i + d + n) % n] : val[Math.min(n - 1, Math.max(0, i + d))]);
    // Contraste: cada barra se separa de sus vecinas, para que se lea la forma de la música y no un bloque.
    if (!s.smooth) {
      for (let i = 0; i < n; i++) {
        const mean = (near(i, -3) + near(i, -2) + near(i, -1) + val[i] + near(i, 1) + near(i, 2) + near(i, 3)) / 7;
        tmp[i] = Math.max(0, val[i] + (val[i] - mean) * 1.1);
      }
      val.set(tmp);
    }
    // En los simétricos los graves van en el centro: que entre golpe y golpe no quede un hueco ahí.
    if (ring || s.center) {
      let core = 0;
      for (let i = 0; i < n; i++) if (place(i) < 0.16 && val[i] > core) core = val[i];
      for (let i = 0; i < n; i++) {
        const u = place(i);
        if (u < 0.1) val[i] = Math.max(val[i], core * (0.86 - u * 3));
      }
    }
    // Volumen automático: una canción suave también llena el espacio, sin que el silencio se infle.
    let high = 0;
    for (let i = 0; i < n; i++) if (val[i] > high) high = val[i];
    crest = high > crest ? crest + (high - crest) * (1 - Math.exp(-f.dt * 12)) : crest + (high - crest) * (1 - Math.exp(-f.dt * 0.5));
    const gain = Math.min(1.9, 0.94 / Math.max(0.3, crest));
    for (let i = 0; i < n; i++) val[i] = Math.min(1, val[i] * gain);
    for (let p = 0; p < (s.smooth ?? 0); p++) {
      for (let i = 0; i < n; i++) {
        tmp[i] = val[i] * 0.5 + (near(i, -1) + near(i, 1)) * 0.25;
      }
      val.set(tmp);
    }
    for (let i = 0; i < n; i++) {
      peak[i] = Math.max(val[i], peak[i] - f.dt * 0.4);
      slow[i] += (val[i] - slow[i]) * (1 - Math.exp(-f.dt * 5));
    }

    /** Un color por barra, ya en texto. */
    const colors = (alpha = 1, lighten = 0) =>
      keep(`c${alpha} ${lighten}`, () => {
        const wrap = ring && s.colors === ARCO;
        return Array.from({ length: n }, (_, i) => {
          const c = ramp(wrap ? ARCO_VUELTA : s.colors!, wrap ? i / n : place(i));
          return css(c.map((x) => x + (255 - x) * lighten) as RGB, alpha);
        });
      });
    const rect = (x: number, y: number, w: number, h: number) => g.fillRect(x, y, w, h);
    const pill = (x: number, y: number, w: number, h: number) => {
      g.beginPath();
      g.roundRect(x, y, w, h, Math.min(w, h) / 2);
      g.fill();
    };
    /** Corta las barras en segmentos: borra anillos (o renglones) finos. */
    const slice = (seg: number, gap: number, upTo: number, downTo: number) => {
      flat();
      if (!ring) {
        for (let y = seg; y < upTo + seg; y += seg) g.clearRect(0, baseY - y, W, gap);
        for (let y = seg; y < downTo + seg; y += seg) g.clearRect(0, baseY + y - gap, W, gap);
        return;
      }
      g.globalCompositeOperation = "destination-out";
      g.globalAlpha = 1;
      g.strokeStyle = "#000";
      g.lineWidth = gap;
      g.beginPath();
      for (let y = seg; y < upTo + seg; y += seg) {
        g.moveTo(geo.cx + geo.r + y, geo.cy);
        g.arc(geo.cx, geo.cy, geo.r + y, 0, Math.PI * 2);
      }
      for (let y = seg; y < downTo && geo.r - y > 1; y += seg) {
        g.moveTo(geo.cx + geo.r - y, geo.cy);
        g.arc(geo.cx, geo.cy, geo.r - y, 0, Math.PI * 2);
      }
      g.stroke();
      g.globalCompositeOperation = "source-over";
    };
    /** Luz de fondo detrás de las barras. */
    const haze = (list: [number, number, number, string][]) => {
      flat();
      g.globalCompositeOperation = "destination-over";
      g.globalAlpha = 0.75 + f.pulse * 0.25;
      list.forEach(([x, y, r, color], k) => {
        const R = r * Math.max(W, H * 0.8);
        g.fillStyle = keep(`h${k}`, () => {
          const grad = g.createRadialGradient(W * x, H * y, 0, W * x, H * y, R);
          grad.addColorStop(0, color);
          grad.addColorStop(1, "transparent");
          return grad;
        });
        g.fillRect(0, 0, W, H);
      });
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = 1;
    };
    /** Chispas que suben (o salen) desde las barras. */
    const embers = (rate: number, color: string, hot: string) => {
      flat();
      const many = f.beat ? rate * 5 : Math.random() < f.dt * rate * 9 * (0.2 + f.bass) ? 1 : 0;
      for (let k = 0; k < many && sparks.length < 70; k++) {
        const i = Math.floor(Math.random() * n);
        const h = val[i] * up * (0.4 + Math.random() * 0.6);
        const sp = 16 + Math.random() * 46;
        if (ring) {
          const a = geo.angle + (i / n) * Math.PI * 2 - Math.PI / 2;
          sparks.push({ x: geo.cx + Math.cos(a) * (geo.r + h), y: geo.cy + Math.sin(a) * (geo.r + h), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, s: 0.7 + Math.random() * 1.2 });
        } else {
          sparks.push({ x: x0 + i * step, y: baseY - h, vx: (Math.random() - 0.5) * 16, vy: -sp, life: 1, s: 0.7 + Math.random() * 1.2 });
        }
      }
      sparks = sparks.filter((p) => (p.life -= f.dt * 0.75) > 0);
      for (const p of sparks) {
        p.x += p.vx * f.dt;
        p.y += p.vy * f.dt;
        g.globalAlpha = p.life * 0.9;
        g.fillStyle = p.life > 0.65 ? hot : color;
        g.beginPath();
        g.arc(p.x, p.y, p.s, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    };

    g.globalAlpha = 1;
    switch (id) {
      case "minimal": {
        g.fillStyle = "#fff";
        for (let i = 0; i < n; i++) {
          at(i);
          const h = Math.max(bw, val[i] * up);
          pill(-bw / 2, -h, bw, h);
        }
        break;
      }

      case "neon": {
        const c = colors();
        const tip = colors(1, 0.55);
        g.globalCompositeOperation = "lighter";
        for (let i = 0; i < n; i++) {
          at(i);
          const h = 2 + val[i] * up;
          g.fillStyle = c[i];
          g.globalAlpha = 0.1;
          rect(-bw * 2, -h - bw, bw * 4, h + bw);
          g.globalAlpha = 0.16;
          rect(-bw, -h - bw * 0.5, bw * 2, h + bw * 0.5);
          g.globalAlpha = 0.95;
          rect(-bw / 2, -h, bw, h);
          // Reflejo en dos tramos, cada vez más tenue.
          const d = val[i] * down;
          g.globalAlpha = 0.26;
          rect(-bw / 2, 3, bw, d * 0.45);
          g.globalAlpha = 0.11;
          rect(-bw / 2, 3 + d * 0.45, bw, d * 0.55);
          g.globalAlpha = 0.75;
          g.fillStyle = tip[i];
          rect(-bw / 2, -h, bw, Math.min(h, bw * 1.6));
        }
        g.globalCompositeOperation = "source-over";
        if (!ring) haze([[0.08, 0.7, 0.55, "rgba(20,90,255,0.30)"], [0.55, 0.62, 0.45, "rgba(120,30,255,0.20)"], [0.95, 0.72, 0.5, "rgba(255,20,130,0.28)"]]);
        break;
      }

      case "retro": {
        const seg = Math.max(4, up / (ring ? 11 : 26));
        g.fillStyle = "#ffab3d";
        for (let i = 0; i < n; i++) {
          at(i);
          // Los segmentos apagados también se ven, como en el aparato.
          g.globalAlpha = 0.085;
          rect(-bw / 2, -up, bw, up);
          g.globalAlpha = 0.94;
          const h = Math.max(seg, Math.round((val[i] * up) / seg) * seg);
          rect(-bw / 2, -h, bw, h);
        }
        slice(seg, Math.max(1.1, seg * 0.26), up, 0);
        g.fillStyle = "#ffeccb";
        g.globalAlpha = 1;
        for (let i = 0; i < n; i++) {
          at(i);
          const p = Math.min(up, (Math.round((peak[i] * up) / seg) + 1) * seg);
          rect(-bw / 2, -p, bw, Math.max(1.8, seg * 0.42));
        }
        if (!ring && H > 200) {
          flat();
          g.fillStyle = "rgba(255,171,61,0.8)";
          g.font = "600 9px ui-monospace, monospace";
          g.textAlign = "center";
          const marks = ["31", "63", "125", "250", "500", "1k", "2k", "4k", "8k", "16k"];
          marks.forEach((m, k) => g.fillText(m, x0 + (k + 0.5) * (span / marks.length) - step / 2, baseY + 16));
        }
        if (!ring) haze([[0.5, 0.75, 0.6, "rgba(255,140,30,0.16)"]]);
        break;
      }

      case "degradado": {
        const c = colors();
        const dark = keep("dk", () => Array.from({ length: n }, (_, i) => css(ramp(s.colors!, place(i)).map((x) => x * 0.72) as RGB)));
        const light = colors(1, 0.5);
        for (let i = 0; i < n; i++) {
          at(i);
          const h = bw + val[i] * (up - bw);
          g.fillStyle = dark[i];
          pill(-bw / 2, -h, bw, h);
          g.fillStyle = c[i];
          pill(-bw / 2, -h, bw * 0.74, h);
          // Brillo del tubo y la bolita de arriba.
          g.fillStyle = light[i];
          g.globalAlpha = 0.7;
          pill(-bw * 0.32, -h + bw * 0.9, bw * 0.17, Math.max(0, h - bw * 1.5));
          g.globalAlpha = 1;
          g.beginPath();
          g.arc(-bw * 0.06, -h + bw * 0.45, bw * 0.34, 0, Math.PI * 2);
          g.fill();
        }
        if (!ring) {
          // El piso donde se apoyan.
          flat();
          g.fillStyle = keep("floor", () => {
            const l = g.createLinearGradient(0, baseY, 0, H);
            l.addColorStop(0, "rgba(94,60,190,0.85)");
            l.addColorStop(1, "rgba(60,34,140,0.35)");
            return l;
          });
          g.fillRect(0, baseY - bw * 0.35, W, H - baseY + bw);
          haze([[0.15, 0.1, 0.8, "rgba(180,165,220,0.26)"]]);
        }
        break;
      }

      case "simetrico": {
        const gap = ring ? 1.5 : 2.5;
        for (let i = 0; i < n; i++) {
          at(i);
          // Se afina hacia las orillas, como una onda.
          const taper = ring ? 1 : 1 - place(i) ** 2.4 * 0.8;
          const v = val[i] * taper;
          g.fillStyle = "#fff";
          const h = 3 + v * up;
          rect(-bw / 2, -gap - h, bw, h);
          g.fillStyle = "#a5a5ae";
          const d = 3 + v * down;
          rect(-bw / 2, gap, bw, d);
        }
        break;
      }

      case "elegante": {
        const th = Math.min(3.4, Math.max(2, bw));
        g.fillStyle = "#fff";
        for (let i = 0; i < n; i++) {
          at(i);
          const v = val[i] * (ring ? 1 : 1 - place(i) ** 2 * 0.9);
          g.globalAlpha = 0.55 + v * 0.45;
          const h = th / 2 + v * up;
          const d = th / 2 + v * down;
          pill(-th / 2, -h, th, h + d);
        }
        break;
      }

      case "vintage": {
        const flame = keep("flame", () => {
          const l = g.createLinearGradient(0, 0, 0, -up);
          l.addColorStop(0, "rgba(255,244,205,1)");
          l.addColorStop(0.1, "rgba(255,214,92,1)");
          l.addColorStop(0.34, "rgba(255,146,30,0.95)");
          l.addColorStop(0.68, "rgba(236,62,18,0.8)");
          l.addColorStop(1, "rgba(180,20,10,0.25)");
          return l;
        });
        const embered = keep("emb", () => {
          const l = g.createLinearGradient(0, 0, 0, Math.max(1, down));
          l.addColorStop(0, "rgba(255,140,40,0.55)");
          l.addColorStop(1, "rgba(200,30,10,0)");
          return l;
        });
        const spike = (half: number, y0: number, y1: number) => {
          g.beginPath();
          g.moveTo(-half, y0);
          g.quadraticCurveTo(-half * 0.55, y0 + (y1 - y0) * 0.4, 0, y1);
          g.quadraticCurveTo(half * 0.55, y0 + (y1 - y0) * 0.4, half, y0);
          g.fill();
        };
        g.globalCompositeOperation = "lighter";
        for (let i = 0; i < n; i++) {
          at(i);
          // La llama tiembla un poco.
          const h = 4 + val[i] * up * (0.94 + 0.06 * Math.sin(f.t * 17 + i * 2.3));
          g.fillStyle = flame;
          g.globalAlpha = 0.2;
          spike(bw * 1.5, 0, -h * 1.04);
          g.globalAlpha = 1;
          spike(bw * 0.5, 0, -h);
          if (down > 0) {
            g.fillStyle = embered;
            spike(bw * 0.5, 3, 3 + val[i] * down);
          }
          g.fillStyle = "#fff6dc";
          g.beginPath();
          g.arc(0, 0, bw * 0.34, 0, Math.PI * 2);
          g.fill();
        }
        embers(3, "#ff6a1a", "#ffd27a");
        g.globalCompositeOperation = "source-over";
        if (!ring) haze([[0.5, 0.66, 0.5, "rgba(255,120,20,0.24)"]]);
        break;
      }

      case "sueno": {
        const c = colors();
        const veil = keep("veil", () => {
          const l = g.createLinearGradient(0, 0, 0, -up);
          l.addColorStop(0, "rgba(255,255,255,0.6)");
          l.addColorStop(0.3, "rgba(255,255,255,0.2)");
          l.addColorStop(1, "rgba(255,255,255,0)");
          return l;
        });
        const seg = Math.max(3.6, up / (ring ? 12 : 30));
        for (let i = 0; i < n; i++) {
          at(i);
          const h = Math.max(seg, val[i] * up);
          g.fillStyle = c[i];
          g.globalAlpha = 1;
          rect(-bw / 2, -h, bw, h);
          g.globalAlpha = 0.3;
          rect(-bw / 2, 0, bw, val[i] * down);
          g.globalAlpha = 1;
          g.fillStyle = veil;
          rect(-bw / 2, -h, bw, h);
        }
        slice(seg, Math.max(1, seg * 0.3), up, down);
        if (!ring) haze([[0.2, 0.55, 0.45, "rgba(120,60,255,0.24)"], [0.75, 0.55, 0.5, "rgba(255,50,150,0.22)"]]);
        break;
      }

      case "esencia": {
        const L = (up + down) || up;
        for (let i = 0; i < n; i++) {
          at(i);
          const k = i % 4;
          // Un punto por línea que sube con su parte de la música; el hilo respira.
          const y = down - slow[i] * L * 1.05;
          const reach = L * (0.24 + 0.3 * (0.5 + 0.5 * Math.sin(f.t * 0.7 + i * 1.9)) + val[i] * 0.3);
          const top = Math.max(-up, y - reach * 0.6);
          const end = Math.min(down, y + reach * 0.6);
          g.fillStyle = "#fff";
          g.globalAlpha = 0.16;
          rect(-0.5, top, 1, end - top);
          g.globalAlpha = 0.5;
          rect(-0.5, top + (y - top) * 0.45, 1, Math.max(0, (end - top) * 0.5));
          g.globalAlpha = 1;
          const big = k === 1 || k === 3;
          const a = big ? 4 : 4.4;
          const b = big ? 9 + val[i] * 12 : 4.4;
          rect(-a / 2, Math.max(-up, y - b / 2), a, b);
        }
        break;
      }

      case "espectro": {
        const c = colors();
        const seg = Math.max(3.4, up / (ring ? 12 : 30));
        for (let i = 0; i < n; i++) {
          at(i);
          g.fillStyle = c[i];
          const h = Math.max(seg, val[i] * up);
          g.globalAlpha = 1;
          rect(-bw / 2, -h, bw, h);
          g.globalAlpha = 0.27;
          rect(-bw / 2, 0, bw, val[i] * down);
        }
        slice(seg, Math.max(1, seg * 0.26), up, down);
        // Estela de luz por encima de cada barra (detrás de los segmentos).
        g.globalCompositeOperation = "destination-over";
        for (let i = 0; i < n; i++) {
          at(i);
          g.fillStyle = c[i];
          const h = val[i] * up;
          const p = Math.min(up * 1.12, peak[i] * up * 1.18);
          g.globalAlpha = 0.24;
          rect(-step / 2, -(h + (p - h) * 0.5), step, h + (p - h) * 0.5);
          g.globalAlpha = 0.12;
          rect(-step / 2, -p, step, p);
        }
        g.globalCompositeOperation = "source-over";
        break;
      }

      case "medianoche": {
        g.lineJoin = "round";
        for (let i = 0; i < n; i++) {
          at(i);
          const front = (i * 7) % 5 < 3;
          const h = 4 + val[i] * up;
          g.fillStyle = "#ff2436";
          g.globalAlpha = front ? 0.17 : 0.07;
          rect(-bw / 2, -h, bw, h);
          g.strokeStyle = "#ff3346";
          if (front) {
            g.globalAlpha = 0.22;
            g.lineWidth = 4.5;
            g.strokeRect(-bw / 2, -h, bw, h);
          }
          g.globalAlpha = front ? 0.95 : 0.34;
          g.lineWidth = front ? 1.5 : 1;
          g.strokeStyle = front ? "#ff5560" : "#ff3346";
          g.strokeRect(-bw / 2, -h, bw, h);
          if (down > 0) {
            g.fillStyle = "#ff2436";
            g.globalAlpha = front ? 0.2 : 0.07;
            rect(-bw / 2, 3, bw, val[i] * down);
          }
        }
        // El destello pasea despacio y se enciende con los golpes.
        flat();
        flare += f.dt * 0.03;
        const a = flare * Math.PI * 2;
        const fx = ring ? geo.cx + Math.cos(a) * geo.r : W * (0.5 + 0.34 * Math.sin(a * 0.8));
        const fy = ring ? geo.cy + Math.sin(a) * geo.r : baseY - up * 0.2;
        const R = Math.min(W, H) * (0.13 + f.pulse * 0.1 + f.bass * 0.05) * (ring ? 0.72 : 1);
        g.save();
        g.translate(fx, fy);
        g.scale(R, R);
        g.globalCompositeOperation = "lighter";
        g.globalAlpha = 0.65 + f.pulse * 0.35;
        g.fillStyle = keep("flare", () => {
          const l = g.createRadialGradient(0, 0, 0, 0, 0, 1);
          l.addColorStop(0, "rgba(255,240,214,1)");
          l.addColorStop(0.1, "rgba(255,150,70,0.85)");
          l.addColorStop(0.4, "rgba(255,50,30,0.24)");
          l.addColorStop(1, "transparent");
          return l;
        });
        g.beginPath();
        g.arc(0, 0, 1, 0, Math.PI * 2);
        g.fill();
        for (const [ang, len] of [[0, 2.3], [Math.PI / 2, 1.7], [Math.PI / 4, 1], [-Math.PI / 4, 1]]) {
          g.save();
          g.rotate(ang);
          g.beginPath();
          g.moveTo(-len, 0);
          g.lineTo(0, -0.02);
          g.lineTo(len, 0);
          g.lineTo(0, 0.02);
          g.fillStyle = "rgba(255,130,70,0.75)";
          g.fill();
          g.restore();
        }
        g.restore();
        embers(1.4, "#ff3b2f", "#ffb27a");
        if (!ring) haze([[0.5, 0.95, 0.6, "rgba(255,20,30,0.24)"]]);
        break;
      }

      case "redondeadas": {
        const c = colors();
        for (let i = 0; i < n; i++) {
          at(i);
          const h = bw + val[i] * (up - bw * 2.4);
          g.fillStyle = c[i];
          g.globalAlpha = 0.16;
          pill(-bw * 0.72, -h - bw * 0.22, bw * 1.44, h + bw * 0.44);
          g.globalAlpha = 1;
          pill(-bw / 2, -h, bw, h);
          // El punto se queda arriba y cae despacio, como un acento.
          const top = bw + peak[i] * (up - bw * 2.4);
          g.beginPath();
          g.arc(0, -Math.max(top, h) - bw * 0.72, bw / 2, 0, Math.PI * 2);
          g.fill();
        }
        if (!ring) haze([[0.3, 0.4, 0.42, "rgba(190,20,210,0.26)"], [0.74, 0.42, 0.42, "rgba(10,150,190,0.24)"]]);
        break;
      }

      case "puntos": {
        const c = colors();
        const pitch = Math.max(4.4, Math.min(step, 10));
        const r = pitch * 0.3;
        const rows = Math.floor(up / pitch);
        const low = Math.floor(down / pitch);
        for (let i = 0; i < n; i++) {
          at(i);
          const hi = Math.max(1.6, val[i] * rows);
          const lo = val[i] * low;
          // De la base hacia fuera se van apagando.
          for (let band = 0; band < 3; band++) {
            g.beginPath();
            for (let k = 0; k <= rows; k++) {
              const x = k / Math.max(1, hi);
              if (x > 1.35 || (band === 0 ? x > 0.45 : band === 1 ? x <= 0.45 || x > 0.95 : x <= 0.95)) continue;
              g.moveTo(r, -k * pitch);
              g.arc(0, -k * pitch, r, 0, Math.PI * 2);
              if (k > 0 && k <= low && k <= lo * 1.2) {
                g.moveTo(r, k * pitch);
                g.arc(0, k * pitch, r, 0, Math.PI * 2);
              }
            }
            g.fillStyle = c[i];
            g.globalAlpha = [1, 0.72, 0.3][band];
            g.fill();
          }
          // La línea central, casi blanca.
          g.fillStyle = "#fff";
          g.globalAlpha = 0.85;
          g.beginPath();
          g.arc(0, 0, r * 1.05, 0, Math.PI * 2);
          if (hi > rows * 0.3) {
            g.moveTo(r * 0.8, -pitch);
            g.arc(0, -pitch, r * 0.8, 0, Math.PI * 2);
          }
          g.fill();
        }
        break;
      }
    }
    flat();
    g.globalAlpha = 1;
    g.globalCompositeOperation = "source-over";
  };
}
