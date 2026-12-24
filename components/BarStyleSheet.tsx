import { useEffect, useRef } from "react";
import { Check, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { onBackButton } from "../app/nativeShell";
import { BAR_STYLES, createBarPainter, type BarFrame, type BarMode, type BarStyleId } from "../helpers/barStyles";
import styles from "./BarStyleSheet.module.css";

const NAMES: Record<BarMode, string> = { bars: "Barras", circle: "Círculo", cover: "Carátula" };

/** Un momento de música inventado, igual para todas las vistas previas. */
const SAMPLE: BarFrame = (() => {
  const freq = new Uint8Array(1024);
  for (let i = 0; i < 1024; i++) {
    const u = (i / 1024 / 0.6) ** (1 / 1.75);
    const wave = 0.5 + 0.24 * Math.sin(u * 15 + 0.8) + 0.2 * Math.sin(u * 37 + 2) + 0.12 * Math.sin(u * 83);
    freq[i] = Math.max(20, Math.min(255, 255 * (0.92 - u * 0.42) * wave * 1.12));
  }
  return { freq, bass: 0.6, pulse: 0.35, beat: false, t: 1.4, dt: 0.016 };
})();

function drawClassic(g: CanvasRenderingContext2D, mode: BarMode, w: number, h: number, colors: [string, string]) {
  const n = mode === "bars" ? 26 : 56;
  const ring = Math.min(w, h) * (mode === "cover" ? 0.31 : 0.24);
  for (let i = 0; i < n; i++) {
    const u = mode === "bars" ? i / n : Math.abs(i - n / 2) / (n / 2);
    const v = SAMPLE.freq[Math.floor(u ** 1.7 * 600)] / 255;
    if (mode === "bars") {
      const step = w / n;
      g.fillStyle = i < n / 2 ? colors[0] : colors[1];
      g.globalAlpha = 0.95;
      g.fillRect(i * step + step * 0.15, h * 0.55 - v * h * 0.42, step * 0.7, v * h * 0.42);
      g.globalAlpha = 0.3;
      g.fillRect(i * step + step * 0.15, h * 0.55 + 2, step * 0.7, v * h * 0.26);
    } else {
      const a = (i / n) * Math.PI * 2 + Math.PI / 2;
      const len = 2 + v ** 1.4 * (Math.min(w, h) * 0.48 - ring);
      g.strokeStyle = u > 0.5 ? colors[1] : colors[0];
      g.lineWidth = 1.7;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(w / 2 + Math.cos(a) * ring, h / 2 + Math.sin(a) * ring);
      g.lineTo(w / 2 + Math.cos(a) * (ring + len), h / 2 + Math.sin(a) * (ring + len));
      g.stroke();
    }
  }
  g.globalAlpha = 1;
}

const Preview = ({ id, mode, colors }: { id: BarStyleId; mode: BarMode; colors: [string, string] }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    const g = cv?.getContext("2d");
    if (!cv || !g) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const min = Math.min(w, h);
    if (id === "clasico") drawClassic(g, mode, w, h, colors);
    else {
      const paint = createBarPainter(g);
      const r = min * (mode === "cover" ? 0.31 : 0.24);
      // Varias vueltas: los picos y los puntos necesitan un momento para acomodarse.
      for (let k = 0; k < 24; k++) {
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, w, h);
        const fade = k < 12 ? 1 : 0.93;
        const f = { ...SAMPLE, t: SAMPLE.t + k * 0.05, dt: 0.05, freq: fade === 1 ? SAMPLE.freq : SAMPLE.freq.map((x) => x * fade) };
        paint(id, f, mode === "bars" ? { kind: "line", w, h, dpr } : { kind: "ring", w, h, dpr, cx: w / 2, cy: h / 2, r, up: min * 0.48 - r, down: mode === "cover" ? 0 : r * 0.42, angle: 0 });
      }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    if (mode === "cover") {
      // El disco, en pequeño.
      const r = min * 0.285;
      const l = g.createLinearGradient(w / 2 - r, h / 2 - r, w / 2 + r, h / 2 + r);
      l.addColorStop(0, colors[0]);
      l.addColorStop(1, colors[1]);
      g.fillStyle = "#0d0b11";
      g.beginPath();
      g.arc(w / 2, h / 2, r, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = l;
      g.beginPath();
      g.arc(w / 2, h / 2, r * 0.84, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = "#0d0b11";
      g.beginPath();
      g.arc(w / 2, h / 2, r * 0.09, 0, Math.PI * 2);
      g.fill();
    }
  }, [id, mode, colors]);
  return <canvas ref={ref} className={styles.preview} aria-hidden="true" />;
};

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  mode: BarMode;
  value: BarStyleId;
  onPick: (id: BarStyleId) => void;
  colors: [string, string] | null;
}

const FALLBACK: [string, string] = ["#ff3d9a", "#7c4dff"];

/** Elegir cómo se ven las barras de un visualizador. */
export const BarStyleSheet = ({ open, onOpenChange, mode, value, onPick, colors }: Props) => {
  useEffect(() => (open ? onBackButton(() => onOpenChange(false)) : undefined), [open, onOpenChange]);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => list.current?.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest" }), 60);
    return () => window.clearTimeout(id);
  }, [open]);
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" hideClose className={styles.sheet}>
        <span className={styles.grab} aria-hidden="true" />
        <header className={styles.head}>
          <div>
            <SheetTitle className={styles.title}>Estilo de {NAMES[mode]}</SheetTitle>
            <SheetDescription className={styles.text}>Cada visualizador recuerda el suyo.</SheetDescription>
          </div>
          <SheetClose className={styles.close} aria-label="Cerrar">
            <X size={18} />
          </SheetClose>
        </header>
        <div className={styles.grid} ref={list} role="group" aria-label={`Estilos de ${NAMES[mode]}`}>
          {BAR_STYLES.filter((s) => s.in.includes(mode)).map((s) => (
            <button key={s.id} type="button" className={styles.card} aria-pressed={value === s.id} aria-label={s.label} onClick={() => onPick(s.id)}>
              <span className={styles.frame}>
                <Preview id={s.id} mode={mode} colors={colors ?? FALLBACK} />
                {value === s.id && (
                  <span className={styles.on}>
                    <Check size={15} strokeWidth={3} />
                  </span>
                )}
              </span>
              <strong>{s.label}</strong>
              <small>{s.hint}</small>
            </button>
          ))}
        </div>
      </SheetContent>
    </Sheet>
  );
};
