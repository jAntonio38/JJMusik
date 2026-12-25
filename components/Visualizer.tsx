import { useEffect, useRef } from "react";
import { createAccent } from "../helpers/accent";
import { barTint, createBarPainter, type BarStyleId } from "../helpers/barStyles";
import styles from "./Visualizer.module.css";
import { MAX_LATENCY_MS, autoLatencyMs, bassTaps } from "../helpers/vizSync";

export type VisualizerMode =
  | "bars"
  | "wave"
  | "circle"
  | "particles"
  | "mountains"
  | "tunnel"
  | "cover"
  | "aurora"
  | "stars"
  | "blob"
  | "synthwave"
  | "spectrogram"
  | "helix";

interface Props {
  analyser: AnalyserNode | null;
  playing: boolean;
  mode: VisualizerMode;
  /** Two colors (e.g. from the cover). Falls back to the theme's. */
  colors?: [string, string] | null;
  /** Cover image, used by the "cover" mode. */
  coverUrl?: string;
  /** Changes when the theme changes so theme colors are re-read. */
  themeKey?: string;
  className?: string;
  /** Suena por Bluetooth: el sonido llega más tarde que la imagen. */
  bluetooth?: boolean;
  /** Ajuste manual de sincronía en ms (+ retrasa las figuras). */
  syncMs?: number;
  /** Estilo de las barras (Barras, Círculo y Carátula). Cambia sin reiniciar la animación. */
  barStyle?: BarStyleId;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  size: number;
  mix: number;
}

interface Ring {
  r: number;
  a: number;
}

interface Star {
  x: number;
  y: number;
  z: number;
  pz: number;
}

interface Frame {
  freq: Uint8Array;
  wave: Uint8Array;
  bass: number;
  mid: number;
  treble: number;
  level: number;
  pulse: number;
  beat: boolean;
  /** Golpe que destaca de los demás. */
  strong: boolean;
  t: number;
  dt: number;
  w: number;
  h: number;
  c1: string;
  c2: string;
  grad: CanvasGradient;
}

const avg = (a: Uint8Array, from: number, to: number) => {
  const lo = Math.max(0, Math.floor(from));
  const hi = Math.min(a.length, Math.max(lo + 1, Math.ceil(to)));
  let s = 0;
  for (let i = lo; i < hi; i++) s += a[i];
  return s / (hi - lo) / 255;
};

export const Visualizer = ({
  analyser,
  playing,
  mode,
  colors,
  coverUrl,
  themeKey,
  className,
  bluetooth = false,
  syncMs = 0,
  barStyle = "clasico",
}: Props) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Se leen en cada cuadro sin reiniciar la animación.
  const barRef = useRef(barStyle);
  barRef.current = barStyle;
  const syncRef = useRef({ bluetooth, syncMs });
  syncRef.current = { bluetooth, syncMs };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const paintBars = createBarPainter(ctx);
    let raf = 0;
    let ratio = 1;
    let width = 0;
    let height = 0;
    const style = getComputedStyle(canvas);
    const c1 = colors?.[0] ?? (style.getPropertyValue("--primary").trim() || "#ff3d9a");
    const c2 = colors?.[1] ?? (style.getPropertyValue("--accent").trim() || "#7c4dff");

    const bins = analyser ? analyser.frequencyBinCount : 1024;
    const freq = new Uint8Array(bins);
    const wave = new Uint8Array(analyser ? analyser.fftSize : 2048);
    const sampleRate = analyser?.context.sampleRate ?? 44100;
    const binHz = sampleRate / (analyser ? analyser.fftSize : 2048);
    const windowMs = ((analyser ? analyser.fftSize : 2048) / sampleRate) * 500;

    // Sincronía: lo que el analizador ve ahora se oye un poco después (buffer de salida y,
    // con Bluetooth, 150–300 ms más). Se guardan los últimos cuadros y se dibuja el que
    // corresponde a lo que está sonando de verdad.
    // Se guarda un cuadro cada ~12 ms (no uno por refresco: a 120 Hz se llenaría en
    // medio segundo y con Bluetooth no alcanzaría para esperar lo suficiente).
    const POOL = 150;
    const STEP_MS = 11.5;
    let lastPush = -1e9;
    const pool = Array.from({ length: POOL }, () => ({
      t: -1,
      e: 0,
      f: new Uint8Array(bins),
      w: new Uint8Array(analyser ? analyser.fftSize : 2048),
    }));
    // Graves filtrados (bombo y bajo), sin saturar: de aquí salen los golpes.
    const bassTap = analyser ? bassTaps.get(analyser) ?? null : null;
    const lowBuf = new Float32Array(bassTap ? bassTap.fftSize : 1);
    let head = 0;
    let latencyMs = 0;
    let latencyCheckedAt = 0;
    const smooth = new Float32Array(bins);
    const readLatency = () => {
      const { bluetooth: bt, syncMs: user } = syncRef.current;
      latencyMs = Math.min(MAX_LATENCY_MS, Math.max(0, autoLatencyMs(analyser?.context, bt) + user));
    };

    // Beat detection state: subida brusca de graves (flujo) frente a su media reciente.
    const history: number[] = [];
    let prevBass = 0;
    let pulse = 0;
    // Energía de los graves: media lenta, pico que cae despacio y envolvente rápida.
    let eAvg = 0;
    let ePeak = 1e-4;
    let eEnv = 0;
    let kick = 0;
    let lastBeat = 0;
    // Un golpe se mide en su punto más alto, que llega unos cuadros después de empezar.
    const accent = createAccent();
    let hitAt = -1;
    let hitTop = 0;
    let lastTime = performance.now();
    let angle = 0;
    const particles: Particle[] = [];
    const rings: Ring[] = [];
    const stars: Star[] = [];
    let gridOffset = 0;
    const buf = document.createElement("canvas");
    const bctx = buf.getContext("2d");
    let coverImg: HTMLImageElement | null = null;
    if (coverUrl && mode === "cover") {
      const img = new Image();
      img.onload = () => {
        coverImg = img;
      };
      img.src = coverUrl;
    }

    const resize = () => {
      // Más de 2× no se nota y baja los cuadros por segundo en móviles.
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      ratio = dpr;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buf.width = Math.max(1, Math.floor(width));
      buf.height = Math.max(1, Math.floor(height));
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    // ---------- drawing modes
    const drawBars = (f: Frame) => {
      const count = Math.max(24, Math.floor(f.w / 10));
      const gap = 3;
      const barW = Math.max(2, f.w / count - gap);
      const mid = f.h / 2;
      ctx.fillStyle = f.grad;
      for (let i = 0; i < count; i++) {
        const pos = Math.pow(i / count, 1.7);
        const v = f.freq[Math.floor(pos * f.freq.length * 0.75)] / 255;
        const hgt = Math.min(mid - 2, Math.max(2, v * f.h * 0.44 * (1 + f.pulse * 0.34 * (1 - (i / count) * 0.6))));
        const x = i * (barW + gap);
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.roundRect(x, mid - hgt, barW, hgt, 2);
        ctx.fill();
        ctx.globalAlpha = 0.3;
        ctx.beginPath();
        ctx.roundRect(x, mid + 2, barW, hgt * 0.7, 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const drawWave = (f: Frame) => {
      ctx.lineJoin = "round";
      ctx.strokeStyle = f.grad;
      ctx.shadowColor = f.c1;
      ctx.shadowBlur = 12 + f.pulse * 22;
      const step = Math.max(1, Math.floor(f.wave.length / f.w));
      for (let pass = 0; pass < 2; pass++) {
        ctx.globalAlpha = pass === 0 ? 1 : 0.35;
        ctx.lineWidth = pass === 0 ? 2.5 + f.bass * 3 : 1.5;
        ctx.beginPath();
        for (let x = 0; x < f.w; x++) {
          const v = f.wave[Math.min(f.wave.length - 1, x * step)] / 128 - 1;
          const amp = f.h * (0.38 + f.pulse * 0.2) * (pass === 0 ? 1 : -0.6);
          const y = f.h / 2 + v * amp;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    };

    /** Ondas que salen del centro, solo con los golpes fuertes. */
    const drawRipples = (f: Frame, r0: number, max: number, stroke: string | CanvasGradient = f.grad) => {
      if (f.strong) rings.push({ r: r0, a: 1 });
      while (rings.length > 6) rings.shift();
      ctx.strokeStyle = stroke;
      for (let i = rings.length - 1; i >= 0; i--) {
        const g = rings[i];
        g.r += f.dt * max * 0.62;
        g.a -= f.dt * 0.75;
        if (g.a <= 0 || g.r > max * 1.25) {
          rings.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = g.a * 0.75;
        ctx.lineWidth = 1 + g.a * 5;
        ctx.beginPath();
        ctx.arc(f.w / 2, f.h / 2, g.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    // Círculo: un aro con líneas que salen hacia afuera, su reflejo hacia adentro y un punto
    // que marca hasta dónde llegó cada una.
    const LINES = 120;
    const lineV = new Float32Array(LINES);
    const peaks = new Float32Array(LINES);
    const drawCircle = (f: Frame) => {
      const cx = f.w / 2;
      const cy = f.h / 2;
      const min = Math.min(f.w, f.h);
      const base = min * 0.215 * (1 + f.pulse * 0.13 + f.bass * 0.05);
      const room = min * 0.485 - base;
      angle += f.dt * (0.12 + f.mid * 0.5);

      // Fuerza de cada línea, en espejo (no se nota la unión) y suavizada con sus vecinas.
      const half = LINES / 2;
      const at = (i: number) => {
        const m = i < half ? i : LINES - 1 - i;
        // Los agudos siempre traen menos fuerza: se compensan para que el aro se vea lleno.
        return (f.freq[Math.floor((m / half) ** 1.6 * f.freq.length * 0.55)] / 255) * (0.92 + (m / half) * 0.75);
      };
      for (let i = 0; i < LINES; i++) {
        const v = at(i) * 0.6 + (at((i + 1) % LINES) + at((i + LINES - 1) % LINES)) * 0.2;
        lineV[i] = Math.min(1, v ** 1.25 * (1 + f.pulse * 0.2));
        peaks[i] = Math.max(lineV[i], peaks[i] - f.dt * 0.42);
      }

      const glow = ctx.createRadialGradient(cx, cy, base * 0.1, cx, cy, base * 1.9);
      glow.addColorStop(0, f.c1);
      glow.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.14 + f.pulse * 0.3;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, base * 1.9, 0, Math.PI * 2);
      ctx.fill();

      // El color da la vuelta completa, sin cortes.
      const color = ctx.createConicGradient(angle, cx, cy);
      color.addColorStop(0, f.c1);
      color.addColorStop(0.5, f.c2);
      color.addColorStop(1, f.c1);
      ctx.strokeStyle = color;
      ctx.lineCap = "round";
      const width = Math.max(2, ((Math.PI * 2 * base) / LINES) * 0.5);
      const rays = (from: (v: number) => number, to: (v: number) => number) => {
        ctx.beginPath();
        for (let i = 0; i < LINES; i++) {
          const a = angle + (i / LINES) * Math.PI * 2;
          const c = Math.cos(a);
          const s = Math.sin(a);
          const r0 = from(lineV[i]);
          const r1 = to(lineV[i]);
          ctx.moveTo(cx + c * r0, cy + s * r0);
          ctx.lineTo(cx + c * r1, cy + s * r1);
        }
        ctx.stroke();
      };
      const start = base + width * 1.6;
      const end = (v: number) => start + 2 + v * (room - width * 2);
      // Resplandor, línea y reflejo hacia el centro.
      ctx.globalAlpha = 0.16 + f.pulse * 0.12;
      ctx.lineWidth = width * 2.6;
      rays(() => start, end);
      ctx.globalAlpha = 1;
      ctx.lineWidth = width;
      rays(() => start, end);
      ctx.globalAlpha = 0.38;
      rays((v) => base * 0.93 - v * base * 0.34, () => base * 0.93);

      // Aro
      ctx.globalAlpha = 0.95;
      ctx.lineWidth = 2.5 + f.pulse * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, base, 0, Math.PI * 2);
      ctx.stroke();

      // Puntos que se quedan arriba y bajan despacio.
      ctx.fillStyle = "#fff";
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      for (let i = 0; i < LINES; i += 2) {
        if (peaks[i] < 0.06) continue;
        const a = angle + (i / LINES) * Math.PI * 2;
        const r = end(peaks[i]) + width * 1.7;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        const d = width * 0.42;
        ctx.moveTo(x + d, y);
        ctx.arc(x, y, d, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.globalAlpha = 1;
    };

    /** Círculo con otro estilo de barra: el mismo aro que gira, con las barras hacia los dos lados. */
    const drawStyledCircle = (f: Frame, id: Exclude<BarStyleId, "clasico">) => {
      const cx = f.w / 2;
      const cy = f.h / 2;
      const min = Math.min(f.w, f.h);
      const base = min * 0.225 * (1 + f.pulse * 0.1 + f.bass * 0.05);
      angle += f.dt * (0.1 + f.mid * 0.35);
      paintBars(id, f, { kind: "ring", w: f.w, h: f.h, dpr: ratio, cx, cy, r: base, up: min * 0.485 - base, down: base * 0.42, angle });
      const [t1, t2] = barTint(id)!;
      ctx.globalCompositeOperation = "destination-over";
      const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, base * 1.9);
      halo.addColorStop(0, t1);
      halo.addColorStop(0.6, t2);
      halo.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.08 + f.pulse * 0.16;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, base * 1.9, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
    };

    const drawParticles = (f: Frame) => {
      const cx = f.w / 2;
      const cy = f.h / 2;
      const orb = Math.min(f.w, f.h) * 0.07 * (1 + f.pulse * 0.6 + f.bass * 0.4);
      if (f.beat) {
        const n = 16 + Math.floor(f.bass * 34);
        for (let i = 0; i < n && particles.length < 450; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = (60 + Math.random() * 180) * (0.6 + f.bass);
          particles.push({
            x: cx, y: cy,
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
            life: 1, size: 1.5 + Math.random() * 2.5, mix: Math.random(),
          });
        }
      }
      if (Math.random() < f.treble * 1.5 && particles.length < 450) {
        const a = Math.random() * Math.PI * 2;
        particles.push({
          x: cx + Math.cos(a) * orb, y: cy + Math.sin(a) * orb,
          vx: Math.cos(a) * 40, vy: Math.sin(a) * 40,
          life: 0.8, size: 1 + Math.random() * 1.5, mix: Math.random(),
        });
      }
      ctx.globalCompositeOperation = "lighter";
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, orb * 3);
      glow.addColorStop(0, f.c1);
      glow.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.5 + f.pulse * 0.4;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, cy, orb * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= f.dt * 0.7;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        p.vx *= 1 - f.dt * 0.9;
        p.vy *= 1 - f.dt * 0.9;
        p.x += p.vx * f.dt;
        p.y += p.vy * f.dt;
        ctx.globalAlpha = Math.min(1, p.life);
        ctx.fillStyle = p.mix > 0.5 ? f.c1 : f.c2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.5 + p.life), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = f.c2;
      ctx.beginPath();
      ctx.arc(cx, cy, orb, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
    };

    const drawMountains = (f: Frame) => {
      const layers = [
        { alpha: 0.28, scale: 1.0, offset: 0, smooth: 7 },
        { alpha: 0.5, scale: 0.78, offset: 40, smooth: 4 },
        { alpha: 0.95, scale: 0.55, offset: 90, smooth: 2 },
      ];
      const points = 64;
      for (const L of layers) {
        const ys: number[] = [];
        for (let i = 0; i <= points; i++) {
          const pos = Math.pow(i / points, 1.6);
          const idx = Math.floor(pos * f.freq.length * 0.7) + L.offset * 0;
          const v = avg(f.freq, idx - L.smooth, idx + L.smooth);
          ys.push(f.h - v * f.h * 0.85 * L.scale * (1 + f.pulse * 0.25) - 4);
        }
        const vert = ctx.createLinearGradient(0, 0, 0, f.h);
        vert.addColorStop(0, f.c1);
        vert.addColorStop(1, f.c2);
        ctx.globalAlpha = L.alpha;
        ctx.fillStyle = vert;
        ctx.beginPath();
        ctx.moveTo(0, f.h);
        ctx.lineTo(0, ys[0]);
        for (let i = 1; i <= points; i++) {
          const x0 = ((i - 1) / points) * f.w;
          const x1 = (i / points) * f.w;
          ctx.quadraticCurveTo(x0, ys[i - 1], (x0 + x1) / 2, (ys[i - 1] + ys[i]) / 2);
        }
        ctx.lineTo(f.w, ys[points]);
        ctx.lineTo(f.w, f.h);
        ctx.closePath();
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const drawTunnel = (f: Frame) => {
      const cx = f.w / 2;
      const cy = f.h / 2;
      const maxR = Math.hypot(cx, cy);
      if (f.beat) rings.push({ r: 0.03, a: 1 });
      angle += f.dt * (0.2 + f.treble * 2);
      ctx.lineCap = "round";
      ctx.strokeStyle = f.c2;
      ctx.lineWidth = 1.5;
      const spokes = 14;
      for (let i = 0; i < spokes; i++) {
        const a = angle + (i / spokes) * Math.PI * 2;
        const len = maxR * (0.25 + f.freq[Math.floor((i / spokes) * 200)] / 255 * 0.75);
        ctx.globalAlpha = 0.15 + f.mid * 0.4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * maxR * 0.05, cy + Math.sin(a) * maxR * 0.05);
        ctx.lineTo(cx + Math.cos(a) * len, cy + Math.sin(a) * len);
        ctx.stroke();
      }
      ctx.strokeStyle = f.grad;
      for (let i = rings.length - 1; i >= 0; i--) {
        const r = rings[i];
        r.r += f.dt * (0.35 + f.bass * 0.9) * (0.4 + r.r);
        r.a = Math.max(0, 1 - r.r);
        if (r.a <= 0) {
          rings.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = r.a;
        ctx.lineWidth = 1 + r.r * 9;
        ctx.beginPath();
        ctx.arc(cx, cy, r.r * maxR, 0, Math.PI * 2);
        ctx.stroke();
      }
      const core = Math.min(f.w, f.h) * 0.06 * (1 + f.pulse * 0.9);
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = f.c1;
      ctx.beginPath();
      ctx.arc(cx, cy, core, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    };

    // Album art in the middle, beating with the bass, with the spectrum around it.
    // Carátula: la portada gira como un disco, con surcos, en cada golpe saltan destellos y con los fuertes salen ondas.
    const drawCover = (f: Frame) => {
      const cx = f.w / 2;
      const cy = f.h / 2;
      const min = Math.min(f.w, f.h);
      const R = min * 0.265 * (1 + f.pulse * 0.07 + f.bass * 0.035);
      const rim = R * 1.13;
      if (playing) angle += f.dt * 0.55; // unas 5 vueltas por minuto

      const glow = ctx.createRadialGradient(cx, cy, R * 0.8, cx, cy, min * 0.62);
      glow.addColorStop(0, f.c1);
      glow.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.2 + f.pulse * 0.3;
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, f.w, f.h);

      const styled = barRef.current;
      const tint = barTint(styled);
      if (styled !== "clasico" && tint) {
        // Las barras primero: algunos estilos las cortan borrando, y no deben borrar lo demás.
        ctx.clearRect(0, 0, f.w, f.h);
        paintBars(styled, f, { kind: "ring", w: f.w, h: f.h, dpr: ratio, cx, cy, r: rim * 1.05, up: Math.max(8, min * 0.49 - rim * 1.05), down: 0, angle: 0 });
        ctx.globalCompositeOperation = "destination-over";
        drawRipples(f, rim, min * 0.5, tint[1]);
        const halo = ctx.createRadialGradient(cx, cy, R * 0.8, cx, cy, min * 0.62);
        halo.addColorStop(0, tint[0]);
        halo.addColorStop(1, "transparent");
        ctx.globalAlpha = 0.13 + f.pulse * 0.2;
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, f.w, f.h);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      } else drawRipples(f, rim, min * 0.5);

      // Barras redondeadas; el color va dando la vuelta.
      const count = tint ? 0 : 84;
      const r0 = rim * 1.06;
      const room = Math.max(6, min * 0.495 - r0);
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(2.4, ((Math.PI * 2 * r0) / 84) * 0.5);
      for (const side of [0, 1]) {
        ctx.strokeStyle = side ? f.c2 : f.c1;
        ctx.globalAlpha = 0.92;
        ctx.beginPath();
        for (let i = 0; i < count; i++) {
          const m = Math.abs(i - count / 2) / (count / 2);
          if ((m > 0.5 ? 1 : 0) !== side) continue;
          const v = f.freq[Math.floor(m ** 1.5 * f.freq.length * 0.5)] / 255;
          const len = 2 + v ** 1.5 * room;
          const a = (i / count) * Math.PI * 2 + Math.PI / 2;
          const c = Math.cos(a);
          const s = Math.sin(a);
          ctx.moveTo(cx + c * r0, cy + s * r0);
          ctx.lineTo(cx + c * (r0 + len), cy + s * (r0 + len));
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      // Disco: borde de vinilo con surcos y la portada dando vueltas.
      ctx.fillStyle = "#0d0b11";
      ctx.beginPath();
      ctx.arc(cx, cy, rim, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgb(255 255 255 / 0.13)";
      ctx.lineWidth = 0.8;
      for (let k = 1; k < 4; k++) {
        ctx.beginPath();
        ctx.arc(cx, cy, R + ((rim - R) * k) / 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.clip();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      if (coverImg) {
        const s = Math.max((R * 2) / coverImg.width, (R * 2) / coverImg.height);
        const iw = coverImg.width * s;
        const ih = coverImg.height * s;
        ctx.drawImage(coverImg, -iw / 2, -ih / 2, iw, ih);
      } else {
        const g = ctx.createLinearGradient(-R, -R, R, R);
        g.addColorStop(0, f.c1);
        g.addColorStop(1, f.c2);
        ctx.fillStyle = g;
        ctx.fillRect(-R, -R, R * 2, R * 2);
      }
      ctx.restore();
      // Brillo fijo del vinilo (la luz no gira con el disco) y el eje.
      const shine = ctx.createConicGradient(0.6, cx, cy);
      for (const [at, al] of [[0, 0], [0.08, 0.16], [0.16, 0], [0.5, 0], [0.58, 0.13], [0.66, 0], [1, 0]] as const)
        shine.addColorStop(at, `rgb(255 255 255 / ${al})`);
      ctx.fillStyle = shine;
      ctx.beginPath();
      ctx.arc(cx, cy, rim, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#0d0b11";
      ctx.beginPath();
      ctx.arc(cx, cy, R * 0.055, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgb(255 255 255 / 0.75)";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Destellos que saltan del borde en cada golpe.
      if (f.beat) {
        for (let i = 0; i < 8; i++) {
          const a = Math.random() * Math.PI * 2;
          const v = min * (0.25 + Math.random() * 0.4);
          particles.push({ x: cx + Math.cos(a) * rim, y: cy + Math.sin(a) * rim, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, size: 1.2 + Math.random() * 2.6, mix: Math.random() });
        }
      }
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= f.dt * 1.5;
        if (p.life <= 0 || i > 120) {
          particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * f.dt * p.life;
        p.y += p.vy * f.dt * p.life;
        ctx.globalAlpha = p.life;
        ctx.fillStyle = p.mix > 0.6 ? "#fff" : p.mix > 0.3 ? tint?.[0] ?? f.c1 : tint?.[1] ?? f.c2;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * p.life + 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    // Northern-lights curtains that rise with each frequency band.
    const drawAurora = (f: Frame) => {
      ctx.globalCompositeOperation = "lighter";
      const bands = 4;
      for (let b = 0; b < bands; b++) {
        const energy = avg(f.freq, 3 + b * 45, 45 + b * 45);
        const baseY = f.h * (0.32 + b * 0.11);
        const amp = f.h * (0.05 + energy * 0.26 + f.pulse * 0.1);
        const g = ctx.createLinearGradient(0, baseY - amp * 1.5, 0, baseY + f.h * 0.4);
        const col = b % 2 ? f.c2 : f.c1;
        g.addColorStop(0, "transparent");
        g.addColorStop(0.3, col);
        g.addColorStop(1, "transparent");
        ctx.globalAlpha = 0.16 + energy * 0.5;
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, f.h);
        for (let x = 0; x <= f.w + 8; x += 8) {
          const y =
            baseY +
            Math.sin(x * 0.006 + f.t * (0.45 + b * 0.17) + b * 1.7) * amp +
            Math.sin(x * 0.017 - f.t * 0.9 + b) * amp * 0.35;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(f.w, f.h);
        ctx.closePath();
        ctx.fill();
      }
      // Shimmering rays
      const rays = 26;
      for (let i = 0; i < rays; i++) {
        const v = f.freq[Math.floor((i / rays) * f.freq.length * 0.4)] / 255;
        const x = ((i + 0.5) / rays) * f.w + Math.sin(f.t * 0.7 + i) * 12;
        const g = ctx.createLinearGradient(0, f.h * 0.1, 0, f.h * 0.75);
        g.addColorStop(0, "transparent");
        g.addColorStop(0.5, i % 2 ? f.c1 : f.c2);
        g.addColorStop(1, "transparent");
        ctx.globalAlpha = v * 0.22;
        ctx.fillStyle = g;
        ctx.fillRect(x - 3, f.h * 0.1, 6 + v * 10, f.h * 0.65);
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = "source-over";
    };

    // Flying through stars; faster with louder music, a jump on every beat.
    const drawStars = (f: Frame) => {
      if (stars.length === 0) {
        for (let i = 0; i < 420; i++) {
          const z = Math.random();
          stars.push({ x: Math.random() * 2 - 1, y: Math.random() * 2 - 1, z, pz: z });
        }
      }
      const cx = f.w / 2;
      const cy = f.h / 2;
      const speed = 0.08 + f.level * 1.1 + f.pulse * 1.4;
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.min(f.w, f.h) * 0.5);
      glow.addColorStop(0, f.c2);
      glow.addColorStop(1, "transparent");
      ctx.globalAlpha = 0.12 + f.bass * 0.25;
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, f.w, f.h);
      ctx.lineCap = "round";
      for (const s of stars) {
        s.pz = s.z;
        s.z -= speed * f.dt;
        if (s.z <= 0.02) {
          s.x = Math.random() * 2 - 1;
          s.y = Math.random() * 2 - 1;
          s.z = 1;
          s.pz = 1;
          continue;
        }
        const k = Math.max(f.w, f.h) * 0.5;
        const x = cx + (s.x / s.z) * k;
        const y = cy + (s.y / s.z) * k;
        const px = cx + (s.x / s.pz) * k;
        const py = cy + (s.y / s.pz) * k;
        if (x < -20 || x > f.w + 20 || y < -20 || y > f.h + 20) continue;
        const near = 1 - s.z;
        ctx.globalAlpha = Math.min(1, near * 1.4);
        ctx.strokeStyle = s.x > 0 ? f.c1 : f.c2;
        ctx.lineWidth = 0.5 + near * 2.8;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(x + 0.1, y + 0.1);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    };

    // A soft liquid shape that breathes with the music.
    const drawBlob = (f: Frame) => {
      const cx = f.w / 2;
      const cy = f.h / 2;
      const R = Math.min(f.w, f.h) * 0.22 * (1 + f.pulse * 0.26);
      const n = 96;
      const shape = (scale: number, phase: number) => {
        const pts: [number, number][] = [];
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          const m = i < n / 2 ? i : n - 1 - i;
          const v = f.freq[Math.floor(Math.pow(m / (n / 2), 1.5) * f.freq.length * 0.5)] / 255;
          const wob =
            Math.sin(a * 3 + f.t * 1.3 + phase) * 0.07 + Math.sin(a * 5 - f.t * 0.9 + phase) * 0.04;
          const r = R * scale * (1 + wob + v * 0.5);
          pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
        }
        ctx.beginPath();
        const mid = (p: [number, number], q: [number, number]) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
        const start = mid(pts[n - 1], pts[0]);
        ctx.moveTo(start[0], start[1]);
        for (let i = 0; i < n; i++) {
          const p = pts[i];
          const q = mid(p, pts[(i + 1) % n]);
          ctx.quadraticCurveTo(p[0], p[1], q[0], q[1]);
        }
        ctx.closePath();
      };
      const fill = ctx.createRadialGradient(cx - R * 0.3, cy - R * 0.3, R * 0.1, cx, cy, R * 1.6);
      fill.addColorStop(0, f.c1);
      fill.addColorStop(1, f.c2);
      ctx.fillStyle = fill;
      ctx.globalAlpha = 0.22;
      shape(1.35, 2);
      ctx.fill();
      ctx.globalAlpha = 0.35;
      shape(1.15, 1);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.save();
      ctx.shadowColor = f.c1;
      ctx.shadowBlur = 24 + f.pulse * 30;
      shape(1, 0);
      ctx.fill();
      ctx.restore();
      const shine = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, 0, cx - R * 0.35, cy - R * 0.4, R * 0.6);
      shine.addColorStop(0, "rgba(255,255,255,0.45)");
      shine.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = shine;
      ctx.beginPath();
      ctx.arc(cx - R * 0.35, cy - R * 0.4, R * 0.6, 0, Math.PI * 2);
      ctx.fill();
    };

    // Retro 80s: striped sun, spectrum mountains and a moving neon grid.
    const drawSynthwave = (f: Frame) => {
      const cx = f.w / 2;
      const horizon = f.h * 0.6;
      const sunR = Math.min(f.w * 0.22, f.h * 0.3) * (1 + f.pulse * 0.1);
      const sunY = horizon - sunR * 0.35;

      ctx.save();
      const sg = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
      sg.addColorStop(0, f.c1);
      sg.addColorStop(1, f.c2);
      ctx.shadowColor = f.c1;
      ctx.shadowBlur = 40 + f.bass * 40;
      ctx.fillStyle = sg;
      ctx.beginPath();
      ctx.arc(cx, sunY, sunR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.globalCompositeOperation = "destination-out";
      for (let i = 0; i < 7; i++) {
        const y = sunY + sunR * (0.05 + i * 0.14);
        const hgt = 1.5 + i * 1.6;
        ctx.fillRect(cx - sunR - 2, y, sunR * 2 + 4, hgt);
      }
      ctx.globalCompositeOperation = "source-over";

      // Mountains from the spectrum, mirrored around the center.
      ctx.beginPath();
      ctx.moveTo(0, horizon);
      const steps = 60;
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * f.w;
        const d = Math.abs(i / steps - 0.5) * 2;
        const v = avg(f.freq, Math.pow(1 - d, 1.4) * f.freq.length * 0.35, Math.pow(1 - d, 1.4) * f.freq.length * 0.35 + 6);
        const y = horizon - v * f.h * 0.28 * (0.35 + d * 0.9);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(f.w, horizon);
      ctx.closePath();
      ctx.fillStyle = "rgba(8, 4, 18, 0.88)";
      ctx.fill();
      ctx.strokeStyle = f.c2;
      ctx.lineWidth = 1.5;
      ctx.shadowColor = f.c2;
      ctx.shadowBlur = 10;
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Floor grid
      ctx.fillStyle = "rgba(8, 4, 18, 0.7)";
      ctx.fillRect(0, horizon, f.w, f.h - horizon);
      gridOffset = (gridOffset + f.dt * (0.35 + f.level * 1.6 + f.pulse)) % 1;
      ctx.strokeStyle = f.c1;
      ctx.shadowColor = f.c1;
      ctx.shadowBlur = 8 + f.pulse * 14;
      ctx.lineWidth = 1.2;
      const rows = 12;
      for (let k = 0; k < rows; k++) {
        const p = (k + gridOffset) / rows;
        const y = horizon + (f.h - horizon) * Math.pow(p, 2.2);
        ctx.globalAlpha = 0.25 + p * 0.75;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(f.w, y);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.8;
      for (let i = -14; i <= 14; i++) {
        ctx.beginPath();
        ctx.moveTo(cx + i * f.w * 0.018, horizon);
        ctx.lineTo(cx + i * f.w * 0.16, f.h);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.shadowBlur = 0;
    };

    // Waterfall: the spectrum's history scrolls up like a heat map.
    const drawSpectrogram = (f: Frame) => {
      if (!bctx) return;
      const bw = buf.width;
      const bh = buf.height;
      const row = 2;
      bctx.globalCompositeOperation = "copy";
      bctx.drawImage(buf, 0, -row);
      bctx.globalCompositeOperation = "source-over";
      bctx.clearRect(0, bh - row, bw, row);
      const cols = Math.min(bw, 220);
      const cw = bw / cols;
      for (let i = 0; i < cols; i++) {
        const pos = Math.pow(i / cols, 1.8);
        const v = f.freq[Math.floor(pos * f.freq.length * 0.8)] / 255;
        if (v < 0.04) continue;
        bctx.globalAlpha = Math.pow(v, 1.3);
        bctx.fillStyle = f.c2;
        bctx.fillRect(i * cw, bh - row, cw + 0.5, row);
        if (v > 0.5) {
          bctx.globalAlpha = (v - 0.5) * 2;
          bctx.fillStyle = f.c1;
          bctx.fillRect(i * cw, bh - row, cw + 0.5, row);
        }
        if (v > 0.85) {
          bctx.globalAlpha = (v - 0.85) * 5;
          bctx.fillStyle = "#ffffff";
          bctx.fillRect(i * cw, bh - row, cw + 0.5, row);
        }
      }
      bctx.globalAlpha = 1;
      ctx.drawImage(buf, 0, 0, f.w, f.h);
      // Live spectrum line on top
      ctx.strokeStyle = f.grad;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= cols; i++) {
        const pos = Math.pow(i / cols, 1.8);
        const v = f.freq[Math.min(f.freq.length - 1, Math.floor(pos * f.freq.length * 0.8))] / 255;
        const x = (i / cols) * f.w;
        const y = f.h - 4 - v * f.h * 0.25;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };

    // A double helix whose strands open with each frequency.
    const drawHelix = (f: Frame) => {
      const cy = f.h / 2;
      const n = Math.max(28, Math.floor(f.w / 16));
      const dots: { x: number; y: number; r: number; depth: number; c: string }[] = [];
      ctx.lineWidth = 1.5;
      for (let i = 0; i < n; i++) {
        const x = ((i + 0.5) / n) * f.w;
        const phase = f.t * 1.6 + i * 0.32;
        const v = f.freq[Math.floor(Math.pow(i / n, 1.5) * f.freq.length * 0.6)] / 255;
        const amp = f.h * (0.1 + v * 0.3 + f.pulse * 0.09);
        const s = Math.sin(phase);
        const c = Math.cos(phase);
        const y1 = cy + s * amp;
        const y2 = cy - s * amp;
        ctx.globalAlpha = 0.15 + v * 0.35;
        ctx.strokeStyle = f.grad;
        ctx.beginPath();
        ctx.moveTo(x, y1);
        ctx.lineTo(x, y2);
        ctx.stroke();
        const r = 2 + v * 5;
        dots.push({ x, y: y1, r: r * (1 + c * 0.35), depth: c, c: f.c1 });
        dots.push({ x, y: y2, r: r * (1 - c * 0.35), depth: -c, c: f.c2 });
      }
      dots.sort((a, b) => a.depth - b.depth);
      for (const d of dots) {
        ctx.globalAlpha = 0.45 + (d.depth + 1) * 0.275;
        ctx.fillStyle = d.c;
        ctx.beginPath();
        ctx.arc(d.x, d.y, Math.max(1, d.r), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    // Solo se dibuja lo que se ve: ni fuera de la pantalla ni detrás de una ventana abierta.
    let seen = true;
    const covered = canvas.closest("[role=dialog]") ? () => false : () => document.body.hasAttribute("data-scroll-locked");
    const io = new IntersectionObserver(([e]) => {
      const was = seen;
      seen = e.isIntersecting;
      if (seen && !was && !raf) {
        lastTime = performance.now();
        raf = requestAnimationFrame(draw);
      }
    });
    io.observe(canvas);

    const draw = (now: number) => {
      raf = 0;
      if (!seen) return;
      raf = requestAnimationFrame(draw);
      // En pantallas de 120 Hz bastan 60 cuadros; en pausa la figura apenas se mueve, y tapada menos.
      if (now - lastTime < (covered() ? 95 : playing ? 13 : 30)) return;
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const t = now / 1000;
      const live = !!analyser && playing;

      let bassNow = 0;
      if (live && analyser) {
        if (now - latencyCheckedAt > 1000) {
          latencyCheckedAt = now;
          readLatency();
        }
        if (now - lastPush >= STEP_MS) {
          lastPush = now;
          const slot = pool[head];
          analyser.getByteFrequencyData(slot.f);
          analyser.getByteTimeDomainData(slot.w);
          if (bassTap) {
            bassTap.getFloatTimeDomainData(lowBuf);
            let sum = 0;
            for (let i = 0; i < lowBuf.length; i++) sum += lowBuf[i] * lowBuf[i];
            slot.e = Math.sqrt(sum / lowBuf.length);
          }
          slot.t = now;
          head = (head + 1) % POOL;
        }
        const newest = (head - 1 + POOL) % POOL;
        // El cuadro más reciente que ya se está oyendo. Cada cuadro mira una ventana de
        // audio que ya pasó (la mitad de su FFT), así que se adelanta eso.
        const target = now - latencyMs + windowMs;
        let pick = newest;
        for (let k = 0; k < POOL; k++) {
          const idx = (newest - k + POOL) % POOL;
          const sl = pool[idx];
          if (sl.t < 0) break;
          pick = idx;
          if (sl.t <= target) break;
        }
        const src = pool[pick];
        // Subida rápida y bajada suave: los golpes se ven al instante, sin parpadeo.
        const att = 1 - Math.exp(-dt * 45);
        const rel = 1 - Math.exp(-dt * 10);
        for (let i = 0; i < bins; i++) {
          const v = src.f[i];
          const d = smooth[i];
          smooth[i] = d + (v - d) * (v > d ? att : rel);
          freq[i] = smooth[i];
        }
        wave.set(src.w);
        bassNow = bassTap ? src.e : avg(src.f, 20 / binHz, 160 / binHz);
      } else {
        // Calm idle animation so the canvas is never dead.
        for (let i = 0; i < freq.length; i++) {
          freq[i] = (0.05 + 0.035 * Math.sin(t * 1.4 + i * 0.12)) * 255;
        }
        for (let i = 0; i < wave.length; i++) {
          wave[i] =
            128 +
            Math.sin(i * 0.02 + t * 1.5) * 5 +
            Math.sin(i * 0.05 - t) * 3;
        }
      }

      const specBass = avg(freq, 20 / binHz, 160 / binHz);
      const mid = avg(freq, 160 / binHz, 2000 / binHz);
      const treble = avg(freq, 2000 / binHz, 8000 / binHz);
      const level = avg(freq, 0, freq.length * 0.5);

      let beat = false;
      let bass = specBass;
      if (live && bassTap) {
        // Golpe = la energía de los graves sube de golpe muy por encima de su media reciente.
        const e = bassNow;
        eAvg += (e - eAvg) * (1 - Math.exp(-dt / 0.45));
        ePeak = Math.max(e, ePeak * Math.exp(-dt / 2.5), 1e-4);
        eEnv = e > eEnv ? e : eEnv + (e - eEnv) * (1 - Math.exp(-dt * 9));
        const flux = Math.max(0, e - prevBass) / ePeak;
        prevBass = e;
        history.push(flux);
        if (history.length > 50) history.shift();
        const mean = history.reduce((s, v) => s + v, 0) / history.length;
        const sd = Math.sqrt(history.reduce((s, v) => s + (v - mean) ** 2, 0) / history.length);
        if (
          e > eAvg * 1.22 &&
          e > ePeak * 0.35 &&
          flux > 0.05 &&
          flux > mean + sd * 1.3 &&
          now - lastBeat > 220
        ) {
          beat = true;
          lastBeat = now;
          kick = Math.min(1, 0.55 + (e / Math.max(eAvg, 1e-4) - 1) * 0.6);
        }
        // Lo que dibujan los modos: los graves de verdad, del 0 al 1, con cada golpe arriba.
        bass = Math.min(1, 0.3 * specBass + 0.8 * (eEnv / ePeak) ** 1.5);
      } else if (live) {
        const flux = Math.max(0, bassNow - prevBass);
        prevBass = bassNow;
        history.push(flux);
        if (history.length > 43) history.shift();
        const mean = history.reduce((s, v) => s + v, 0) / history.length;
        const sd = Math.sqrt(history.reduce((s, v) => s + (v - mean) ** 2, 0) / history.length);
        if (bassNow > 0.2 && flux > 0.015 && flux > mean + sd * 1.5 && now - lastBeat > 180) {
          beat = true;
          lastBeat = now;
          kick = 1;
        }
      } else {
        prevBass = 0;
        eEnv = 0;
      }
      let strong = false;
      if (beat) {
        hitAt = now;
        hitTop = 0;
      }
      if (hitAt >= 0) {
        hitTop = Math.max(hitTop, bassNow);
        if (now - hitAt > 70) {
          strong = accent(hitTop, hitAt);
          hitAt = -1;
        }
      }
      pulse = beat ? Math.max(pulse, kick) : Math.max(0, pulse - dt * 5);

      ctx.clearRect(0, 0, width, height);
      const grad = ctx.createLinearGradient(0, 0, width, 0);
      grad.addColorStop(0, c1);
      grad.addColorStop(1, c2);
      const frame: Frame = {
        freq, wave, bass, mid, treble, level, pulse, beat, strong,
        t, dt, w: width, h: height, c1, c2, grad,
      };

      switch (mode) {
        case "bars":
          if (barRef.current === "clasico") drawBars(frame);
          else paintBars(barRef.current, frame, { kind: "line", w: width, h: height, dpr: ratio });
          break;
        case "wave": drawWave(frame); break;
        case "circle":
          if (barRef.current === "clasico") drawCircle(frame);
          else drawStyledCircle(frame, barRef.current);
          break;
        case "particles": drawParticles(frame); break;
        case "mountains": drawMountains(frame); break;
        case "tunnel": drawTunnel(frame); break;
        case "cover": drawCover(frame); break;
        case "aurora": drawAurora(frame); break;
        case "stars": drawStars(frame); break;
        case "blob": drawBlob(frame); break;
        case "synthwave": drawSynthwave(frame); break;
        case "spectrogram": drawSpectrogram(frame); break;
        case "helix": drawHelix(frame); break;
      }
    };
    raf = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
    };
  }, [analyser, playing, mode, colors, coverUrl, themeKey]);

  return (
    <canvas
      ref={canvasRef}
      className={`${styles.canvas} ${className ?? ""}`}
      aria-hidden="true"
    />
  );
};