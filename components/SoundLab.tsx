// «Análisis de audio»: medidor por canal, espectro en vivo y mapa de la canción.
// Cerrado no trabaja nada; abierto, solo mientras se ve en pantalla.
import { useEffect, useRef, useState } from "react";
import { Activity, ChevronDown, Loader2 } from "lucide-react";
import { mapOf, mapTrack } from "../app/soundIa";
import { MAP_HIGH, MAP_LOW, readMap, type SongMap } from "../helpers/songMap";
import { toFile, toView, trimOf } from "../helpers/trims";
import type { Player, Track } from "../helpers/usePlayer";
import styles from "./SoundLab.module.css";

const OPEN_KEY = "jjmusik-analisis";
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const kilo = (hz: number) => `${(hz / 1000).toFixed(1).replace(".", ",").replace(",0", "")} kHz`;

/** Prepara el lienzo a la resolución de la pantalla. Devuelve null si no se ve. */
function canvas(c: HTMLCanvasElement | null) {
  if (!c?.clientWidth) return null;
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  const w = Math.round(c.clientWidth * dpr);
  const h = Math.round(c.clientHeight * dpr);
  if (c.width !== w || c.height !== h) {
    c.width = w;
    c.height = h;
  }
  const g = c.getContext("2d")!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { g, w: c.clientWidth, h: c.clientHeight };
}

const FLOOR = -60;
const pos = (db: number) => Math.max(0, Math.min(1, (db - FLOOR) / (3 - FLOOR)));
const LOW = 20;
const HIGH = 20_000;
const BANDS = 120;

/** Medidor y espectro: los dos beben del mismo reloj. */
const Live = ({ analyser, playing, top }: { analyser: AnalyserNode; playing: boolean; top: number }) => {
  const box = useRef<HTMLDivElement>(null);
  const meter = useRef<HTMLCanvasElement>(null);
  const graph = useRef<HTMLCanvasElement>(null);
  const nums = useRef<(HTMLOutputElement | null)[]>([]);
  const [clip, setClip] = useState(false);
  /** Hasta dónde llega la canción, según el mapa: en vivo no se puede saber con un solo momento. */
  const topRef = useRef(top);
  topRef.current = top;

  useEffect(() => {
    const ctx = analyser.context;
    // Oídos propios, solo mientras esto está abierto.
    const split = ctx.createChannelSplitter(2);
    const ears = [0, 1].map((c) => {
      const a = ctx.createAnalyser();
      a.fftSize = 2048;
      split.connect(a, c);
      return a;
    });
    const wide = ctx.createAnalyser();
    wide.fftSize = 8192;
    wide.smoothingTimeConstant = 0.55;
    wide.minDecibels = -100;
    analyser.connect(split);
    analyser.connect(wide);
    const wave = new Float32Array(2048);
    const spec = new Float32Array(wide.frequencyBinCount);
    const hz = ctx.sampleRate / wide.fftSize;
    const rms = [FLOOR, FLOOR];
    const peak = [FLOOR, FLOOR];
    const held = [0, 0];
    const now_ = new Float32Array(BANDS).fill(-100);
    const max_ = new Float32Array(BANDS).fill(-100);
    let raf = 0;
    let last = 0;
    let texts = 0;
    let clipAt = -1e9;
    let shownClip = false;
    let seen = true;
    let colors = ["#ff2e93", "#8b3dff", "#888"];
    const tint = () => {
      const s = getComputedStyle(box.current!);
      colors = [s.getPropertyValue("--primary").trim() || colors[0], s.getPropertyValue("--accent").trim() || colors[1], s.color];
    };
    tint();

    const tick = (t: number) => {
      raf = 0;
      if (!seen || !box.current) return;
      raf = requestAnimationFrame(tick);
      if (t - last < 30) return; // 30 cuadros bastan para leerlo, y gasta la mitad
      const dt = Math.min(0.1, (t - last) / 1000);
      last = t;

      // ---- Medidor
      ears.forEach((a, c) => {
        a.getFloatTimeDomainData(wave);
        let s = 0;
        let p = 0;
        for (const v of wave) {
          s += v * v;
          const x = Math.abs(v);
          if (x > p) p = x;
        }
        const r = playing ? 10 * Math.log10(s / wave.length + 1e-9) + 3 : FLOOR;
        const q = playing ? 20 * Math.log10(p + 1e-6) : FLOOR;
        rms[c] = r > rms[c] ? r : Math.max(r, rms[c] - dt * 26);
        if (q >= peak[c]) {
          peak[c] = q;
          held[c] = t;
        } else if (t - held[c] > 1200) peak[c] = Math.max(q, peak[c] - dt * 18);
        if (playing && p >= 0.9995) clipAt = t;
      });
      const m = canvas(meter.current);
      if (m) {
        const { g, w, h } = m;
        g.clearRect(0, 0, w, h);
        const row = (h - 6) / 2;
        const fill = g.createLinearGradient(0, 0, w, 0);
        fill.addColorStop(0, "#22c55e");
        fill.addColorStop(pos(-12), "#22c55e");
        fill.addColorStop(pos(-5), "#facc15");
        fill.addColorStop(pos(0), "#ef4444");
        for (let c = 0; c < 2; c++) {
          const y = c * (row + 6);
          const cells = 42;
          const step = w / cells;
          for (let i = 0; i < cells; i++) {
            g.globalAlpha = (i + 0.5) / cells <= pos(rms[c]) ? 1 : 0.16;
            g.fillStyle = fill;
            g.beginPath();
            g.roundRect(i * step, y, step - 2, row, 2);
            g.fill();
          }
          g.globalAlpha = 1;
          if (peak[c] > FLOOR) {
            g.fillStyle = colors[2];
            g.fillRect(Math.min(w - 3, pos(peak[c]) * w - 1.5), y - 1, 3, row + 2);
          }
        }
      }

      // ---- Espectro
      wide.getFloatFrequencyData(spec);
      for (let b = 0; b < BANDS; b++) {
        const f0 = LOW * (HIGH / LOW) ** (b / BANDS);
        const f1 = LOW * (HIGH / LOW) ** ((b + 1) / BANDS);
        let v = -200;
        if (f1 - f0 < hz * 1.5) {
          // Graves: hay menos mediciones que bandas, se pasa suave de una a otra.
          const x = (f0 + f1) / 2 / hz;
          const i = Math.floor(x);
          v = spec[i] + (spec[i + 1] - spec[i]) * (x - i);
        } else for (let i = Math.floor(f0 / hz); i <= f1 / hz; i++) if (spec[i] > v) v = spec[i];
        v = playing ? v + 3 * Math.log2(f0 / 1000) : -100;
        now_[b] = v > now_[b] ? now_[b] + (v - now_[b]) * 0.7 : Math.max(v, now_[b] - dt * 42);
        max_[b] = Math.max(now_[b], max_[b] - dt * 7);
      }
      const s = canvas(graph.current);
      if (s) {
        const { g, w, h } = s;
        g.clearRect(0, 0, w, h);
        const y = (db: number) => h - Math.max(0, Math.min(1, (db + 92) / 72)) * (h - 6);
        const xOf = (f: number) => (Math.log(f / LOW) / Math.log(HIGH / LOW)) * w;
        g.strokeStyle = g.fillStyle = colors[2];
        g.lineWidth = 1;
        g.font = "10px system-ui, sans-serif";
        g.textAlign = "center";
        for (const [f, n] of [[100, "100"], [1000, "1k"], [10_000, "10k"]] as const) {
          g.globalAlpha = 0.16;
          g.beginPath();
          g.moveTo(xOf(f), 14);
          g.lineTo(xOf(f), h);
          g.stroke();
          g.globalAlpha = 0.6;
          g.fillText(n, xOf(f), 10);
        }
        const trace = (d: Float32Array) => {
          g.beginPath();
          g.moveTo(0, h);
          for (let b = 0; b < BANDS; b++) g.lineTo(((b + 0.5) / BANDS) * w, y(d[b]));
          g.lineTo(w, h);
          g.closePath();
        };
        g.globalAlpha = 0.22;
        trace(max_);
        g.fill();
        const paint = g.createLinearGradient(0, 0, 0, h);
        paint.addColorStop(0, colors[0]);
        paint.addColorStop(1, colors[1]);
        g.globalAlpha = 0.92;
        g.fillStyle = paint;
        trace(now_);
        g.fill();
        if (topRef.current) {
          g.globalAlpha = 0.75;
          g.strokeStyle = colors[2];
          g.setLineDash([3, 4]);
          g.beginPath();
          g.moveTo(Math.min(w - 1, xOf(topRef.current)), 14);
          g.lineTo(Math.min(w - 1, xOf(topRef.current)), h);
          g.stroke();
          g.setLineDash([]);
        }
        g.globalAlpha = 1;
      }

      // Los números, cuatro veces por segundo: más rápido no se leen.
      if (t - texts > 250) {
        texts = t;
        nums.current.forEach((o, c) => o && (o.textContent = peak[c] <= FLOOR ? "–∞" : peak[c].toFixed(1).replace("-", "−").replace(".", ",")));
        const c = t - clipAt < 2500;
        if (c !== shownClip) setClip((shownClip = c));
        tint();
      }
    };
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      if (seen && !raf) raf = requestAnimationFrame(tick);
    });
    io.observe(box.current!);
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      analyser.disconnect(split);
      analyser.disconnect(wide);
    };
  }, [analyser, playing]);

  return (
    <div ref={box} className={styles.live}>
      <div className={styles.block}>
        <div className={styles.top}>
          <div>
            <strong>Volumen por canal</strong>
            <small>Izquierdo y derecho, en decibelios</small>
          </div>
          <span className={`${styles.chip} ${clip ? styles.bad : ""}`}>{clip ? "Al límite" : "Sin saturar"}</span>
        </div>
        <div className={styles.meter}>
          <div className={styles.sides} aria-hidden="true">
            <b>I</b>
            <b>D</b>
          </div>
          <canvas ref={meter} role="img" aria-label="Medidor de volumen izquierdo y derecho" />
          <div className={styles.nums}>
            {[0, 1].map((c) => (
              <output key={c} ref={(o) => void (nums.current[c] = o)}>
                –∞
              </output>
            ))}
          </div>
          <div className={styles.scale} aria-hidden="true">
            {[-48, -36, -24, -12, -6, 0].map((d) => (
              <span key={d} style={{ left: `${pos(d) * 100}%` }}>
                {d ? `−${-d}` : 0}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className={styles.block}>
        <div className={styles.top}>
          <div>
            <strong>Espectro en vivo</strong>
            <small>De graves a agudos. La sombra guarda lo más alto.</small>
          </div>
        </div>
        <canvas ref={graph} className={styles.graph} role="img" aria-label="Espectro en vivo" />
      </div>
    </div>
  );
};

/** Del violeta oscuro al amarillo, pasando por el color de la app. */
const HEAT: [number, number, number][] = [
  [10, 6, 24],
  [58, 14, 92],
  [150, 24, 118],
  [236, 58, 92],
  [255, 150, 48],
  [255, 236, 150],
];
function heat(v: number): [number, number, number] {
  const x = (v / 255) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(x));
  const k = x - i;
  return [0, 1, 2].map((c) => HEAT[i][c] + (HEAT[i + 1][c] - HEAT[i][c]) * k) as [number, number, number];
}

const TrackMap = ({ track, player, onTop }: { track: Track; player: Player; onTop: (hz: number) => void }) => {
  const [map, setMap] = useState<SongMap | null>(() => mapOf(track.id));
  const [error, setError] = useState("");
  const cv = useRef<HTMLCanvasElement>(null);
  useEffect(() => onTop(map?.top ?? 0), [map, onTop]);
  useEffect(() => {
    if (map) return;
    const ctrl = new AbortController();
    // Un respiro: si se van pasando canciones, no se decodifica cada una.
    const t = window.setTimeout(() => {
      mapTrack(track, ctrl.signal).then(setMap, (e: unknown) => {
        if (!ctrl.signal.aborted) setError(e instanceof Error && e.message ? e.message : "No se pudo dibujar esta canción");
      });
    }, 900);
    return () => {
      window.clearTimeout(t);
      ctrl.abort();
    };
  }, [track, map]);
  useEffect(() => {
    const c = cv.current;
    if (!c || !map) return;
    c.width = map.cols;
    c.height = map.rows;
    const g = c.getContext("2d")!;
    const img = g.createImageData(map.cols, map.rows);
    for (let x = 0; x < map.cols; x++)
      for (let y = 0; y < map.rows; y++) {
        const [r, gr, b] = heat(map.cells[x * map.rows + y]);
        const i = ((map.rows - 1 - y) * map.cols + x) * 4;
        img.data[i] = r;
        img.data[i + 1] = gr;
        img.data[i + 2] = b;
        img.data[i + 3] = 255;
      }
    g.putImageData(img, 0, 0);
  }, [map]);
  const trim = trimOf(track.id);
  const at = map ? Math.min(1, toFile(trim, player.currentTime) / map.duration) : 0;
  const line = (hz: number) => 100 - (Math.log(hz / MAP_LOW) / Math.log(MAP_HIGH / MAP_LOW)) * 100;
  return (
    <div className={styles.block}>
      <div className={styles.top}>
        <div>
          <strong>Mapa de la canción</strong>
          <small>Abajo los graves, arriba los agudos. Toca para ir a esa parte.</small>
        </div>
        {map && <span className={styles.chip}>Llega a {kilo(map.top)}</span>}
      </div>
      <div
        className={styles.map}
        onClick={(e) => {
          if (!map) return;
          const r = e.currentTarget.getBoundingClientRect();
          player.seek(toView(trim, ((e.clientX - r.left) / r.width) * map.duration));
        }}
      >
        {map ? (
          <>
            <canvas ref={cv} role="img" aria-label="Mapa de la canción" />
            {[100, 1000, 10_000].map((f) => (
              <span key={f} className={styles.freq} style={{ top: `${line(f)}%` }}>
                {f >= 1000 ? `${f / 1000}k` : f}
              </span>
            ))}
            <i className={styles.head} style={{ left: `${at * 100}%` }} />
          </>
        ) : (
          <p role="status">{error || <><Loader2 size={16} className={styles.spin} /> Dibujando la canción…</>}</p>
        )}
      </div>
      {map && (
        <>
          <div className={styles.times}>
            <span>0:00</span>
            <span>{fmt(map.duration)}</span>
          </div>
          <p className={styles.say}>
            {readMap(map, !!track.meta.lossless, track.meta.sampleRate)}
            {map.clips > 40 ? " Está grabada muy fuerte: en algunos golpes la onda llega cortada al máximo." : ""}
          </p>
        </>
      )}
    </div>
  );
};

export const SoundLab = ({ player }: { player: Player }) => {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [top, setTop] = useState(0);
  const { analyser, current, isPlaying } = player;
  return (
    <section className={styles.lab} aria-label="Análisis de audio">
      <button
        type="button"
        className={styles.head_}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
          try {
            localStorage.setItem(OPEN_KEY, open ? "0" : "1");
          } catch {
            // Se abrirá cerrado la próxima vez.
          }
        }}
      >
        <Activity size={19} />
        <span>
          Análisis de audio
          <small>Medidor, espectro y mapa de la canción</small>
        </span>
        <ChevronDown size={19} className={styles.chev} />
      </button>
      {open &&
        (current ? (
          <>
            {analyser ? <Live analyser={analyser} playing={isPlaying && !player.station} top={top} /> : <p className={styles.say}>El medidor y el espectro aparecen al reproducir.</p>}
            <TrackMap key={current.id} track={current} player={player} onTop={setTop} />
          </>
        ) : (
          <p className={styles.say}>Pon una canción para analizarla.</p>
        ))}
    </section>
  );
};
