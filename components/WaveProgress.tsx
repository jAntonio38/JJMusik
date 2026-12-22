import { useEffect, useRef, useState } from "react";
import * as SliderPrimitive from "@radix-ui/react-slider";
import styles from "./WaveProgress.module.css";

interface Props {
  /** Segundo que se muestra. */
  value: number;
  duration: number;
  playing: boolean;
  disabled?: boolean;
  /** Para que la ola suba y baje con la música; sin él se mueve suave. */
  analyser?: AnalyserNode | null;
  /** Mientras se arrastra (null al soltar). */
  onScrub: (t: number | null) => void;
  onSeek: (t: number) => void;
  className?: string;
}

/** Medio ancho del botón que se arrastra: la ola empieza y termina ahí. */
const EDGE = 9;

const fmt = (s: number) => {
  const t = Number.isFinite(s) && s > 0 ? s : 0;
  return `${Math.floor(t / 60)}:${Math.floor(t % 60).toString().padStart(2, "0")}`;
};

/**
 * Barra de progreso en forma de ola: lo que ya sonó es agua en movimiento, que crece con la
 * fuerza de la música, y lo que falta es una línea en calma. En pausa el agua se aplana.
 */
export const WaveProgress = ({ value, duration, playing, disabled, analyser, onScrub, onSeek, className = "" }: Props) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [drag, setDrag] = useState(false);
  const max = duration > 0 ? duration : 1;
  const shown = Math.min(Math.max(0, value), max);
  const live = useRef({ frac: 0, playing, drag, analyser });
  live.current = { frac: duration > 0 ? shown / max : 0, playing, drag, analyser };
  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    const cv = canvasRef.current;
    const g = cv?.getContext("2d");
    if (!cv || !g) return;
    const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let raf = 0;
    let last = 0;
    let w = 0;
    let h = 0;
    let dpr = 1;
    let amp = 0;
    let phase = 0;
    let level = 0.35;
    let peak = 0.05;
    let visible = true;
    let colorsAt = -1e9;
    let from = "#fff";
    let to = "#fff";
    let rail = "#888";
    let buf = new Float32Array(0);

    const colors = (now: number) => {
      if (now - colorsAt < 400) return;
      colorsAt = now;
      // El navegador resuelve aquí las variables del tema (y de la portada).
      const s = getComputedStyle(cv);
      from = s.color;
      to = s.outlineColor;
      rail = s.borderTopColor;
    };

    /** Fuerza de la música de 0 a 1, comparada con lo más fuerte que ha sonado hace poco. */
    const listen = (dt: number) => {
      const an = live.current.analyser;
      let target = 0.35;
      if (an && live.current.playing) {
        const n = Math.min(1024, an.fftSize);
        if (buf.length !== n) buf = new Float32Array(n);
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (let i = 0; i < n; i++) sum += buf[i] * buf[i];
        const rms = Math.sqrt(sum / n);
        peak = Math.max(rms, peak * Math.exp(-dt / 9000), 0.004);
        target = Math.min(1, rms / peak);
      }
      // Sube rápido y baja despacio, como el agua.
      level += (target - level) * (1 - Math.exp(-dt / (target > level ? 70 : 260)));
    };

    const paint = () => {
      const { frac } = live.current;
      const mid = h / 2;
      const x0 = EDGE - 5;
      const x1 = EDGE + frac * (w - EDGE * 2);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      g.lineCap = "round";
      g.lineJoin = "round";

      g.globalAlpha = 1;
      g.strokeStyle = rail;
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(x1, mid);
      g.lineTo(w - x0, mid);
      g.stroke();
      if (x1 <= x0 + 1) return;

      const paintColor = g.createLinearGradient(x0, 0, Math.max(x1, x0 + 40), 0);
      paintColor.addColorStop(0, from);
      paintColor.addColorStop(1, to);
      const len = x1 - x0;
      // Nace en calma, crece y vuelve a la calma al llegar al botón.
      const env = (x: number) => Math.min(1, (x - x0) / 26) * Math.min(1, (x1 - x) / 22);
      const y = (x: number, k: number, p: number, a: number) =>
        mid + a * env(x) * (Math.sin(x * k - p) + 0.32 * Math.sin(x * k * 0.47 - p * 0.6 + 1.3));
      const trace = (k: number, p: number, a: number) => {
        g.beginPath();
        g.moveTo(x0, mid);
        for (let x = x0 + 2; x < x1; x += 2) g.lineTo(x, y(x, k, p, a));
        g.lineTo(x1, mid);
      };
      if (amp > 0.15 && len > 8) {
        g.fillStyle = paintColor;
        g.globalAlpha = 0.2;
        trace(0.115, phase * 0.62 + 2, amp * 1.15);
        g.fill();
        g.globalAlpha = 0.34;
        g.strokeStyle = paintColor;
        g.lineWidth = 2;
        trace(0.125, -phase * 0.45, amp * 0.8);
        g.stroke();
      }
      g.globalAlpha = 1;
      g.strokeStyle = paintColor;
      g.lineWidth = 3.4;
      trace(0.165, phase, amp);
      g.stroke();
    };

    const tick = (now: number) => {
      raf = 0;
      const dt = Math.min(60, now - last || 16);
      // En pantallas de 120 Hz basta con la mitad de los cuadros.
      if (now - last < 10) return ask();
      last = now;
      colors(now);
      listen(dt);
      const s = live.current;
      const goal = s.playing ? (s.drag ? 2 : 1.8 + level * 7.2) * (calm ? 0.5 : 1) : 0;
      amp += (goal - amp) * (1 - Math.exp(-dt / 190));
      if (!calm) phase += dt * (0.0035 + level * 0.0035);
      paint();
      if (visible && (calm ? Math.abs(goal - amp) > 0.05 : s.playing || amp > 0.06)) ask();
      else if (!s.playing) {
        amp = 0;
        paint();
      }
    };
    const ask = () => {
      if (!raf) raf = requestAnimationFrame(tick);
    };
    kick.current = ask;

    const ro = new ResizeObserver(() => {
      w = cv.clientWidth;
      h = cv.clientHeight;
      dpr = Math.min(2.5, window.devicePixelRatio || 1);
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ask();
    });
    ro.observe(cv);
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) ask();
    });
    io.observe(cv);
    const recolor = () => {
      colorsAt = -1e9;
      ask();
    };
    const mo = new MutationObserver(recolor);
    mo.observe(document.documentElement, { attributes: true });
    // Los colores del tema cambian con una transición corta.
    const late = window.setTimeout(recolor, 700);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(late);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      kick.current = () => {};
    };
  }, []);

  useEffect(() => kick.current(), [shown, max, playing, drag]);

  return (
    <SliderPrimitive.Root
      className={`${styles.root} ${drag ? styles.drag : ""} ${className}`}
      value={[shown]}
      max={max}
      step={0.1}
      disabled={disabled}
      onValueChange={([v]) => {
        setDrag(true);
        onScrub(v);
      }}
      onValueCommit={([v]) => {
        setDrag(false);
        onSeek(v);
        onScrub(null);
      }}
      onPointerUp={() => {
        setDrag(false);
        // Si se suelta donde se empezó no hay "commit": que no se quede pegado ahí.
        window.setTimeout(() => onScrub(null), 0);
      }}
      onPointerCancel={() => {
        setDrag(false);
        onScrub(null);
      }}
      aria-label="Progreso"
    >
      <canvas ref={canvasRef} className={styles.wave} aria-hidden="true" />
      <SliderPrimitive.Track className={styles.track} />
      <SliderPrimitive.Thumb className={styles.thumb} aria-label="Progreso" aria-valuetext={`${fmt(shown)} de ${fmt(duration)}`}>
        <span className={styles.bubble} aria-hidden="true">
          {fmt(shown)}
        </span>
      </SliderPrimitive.Thumb>
    </SliderPrimitive.Root>
  );
};
