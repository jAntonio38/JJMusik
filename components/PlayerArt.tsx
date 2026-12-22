import { useEffect, useRef, useState } from "react";
import { FastForward, Music, Rewind } from "lucide-react";
import type { Track } from "../helpers/usePlayer";
import { CoverHdButton } from "./CoverHd";
import styles from "./PlayerArt.module.css";

export type PlayerDesign = "classic" | "ambient" | "vinyl" | "cassette" | "minimal";

interface Props {
  design: PlayerDesign;
  track: Track | null;
  isPlaying: boolean;
  /** 0 to 1: how far into the song we are (moves the cassette tape). */
  progress: number;
  /** Seconds into the song (the turntable can be turned by hand to seek). */
  currentTime: number;
  duration: number;
  onSeek: (seconds: number) => void;
}

const SPOKES = [0, 60, 120, 180, 240, 300];

/** One full turn of the record by hand moves the song this many seconds. */
const SECONDS_PER_TURN = 10;
/** Speed of the record while it plays. */
const SPIN_DEG_PER_SEC = 90;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export const fmtScratch = (s: number) => {
  const t = Math.round(Math.abs(s));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
};

export interface VinylProps {
  track: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  onSeek: (seconds: number) => void;
}

/** Tocadiscos: el disco gira mientras suena y se puede girar con el dedo para moverse por la canción. */
export function useTurntable({ track, isPlaying, currentTime, duration, onSeek }: VinylProps) {
  const platterRef = useRef<HTMLDivElement>(null);
  const recordRef = useRef<HTMLDivElement>(null);
  const angle = useRef(0);
  const drag = useRef<{ last: number; startTime: number; turned: number; target: number } | null>(null);
  const lastSeek = useRef(0);
  const [scratch, setScratch] = useState<number | null>(null);

  const latest = useRef({ currentTime, duration, onSeek });
  latest.current = { currentTime, duration, onSeek };

  const apply = () => {
    if (recordRef.current) {
      recordRef.current.style.transform = `rotate(${angle.current}deg)`;
    }
  };

  // Spin while playing (the hand takes over while dragging).
  useEffect(() => {
    if (!isPlaying || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (drag.current) return;
      angle.current = (angle.current + dt * SPIN_DEG_PER_SEC) % 360;
      apply();
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  const pointerAngle = (e: React.PointerEvent<HTMLDivElement>) => {
    const r = platterRef.current?.getBoundingClientRect();
    if (!r) return 0;
    return (
      (Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2)) * 180) /
      Math.PI
    );
  };

  const maxTime = () => {
    const d = latest.current.duration;
    return d > 0 ? Math.max(0, d - 0.1) : Number.POSITIVE_INFINITY;
  };

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!track) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const t = latest.current.currentTime;
    drag.current = { last: pointerAngle(e), startTime: t, turned: 0, target: t };
    setScratch(0);
  };

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const a = pointerAngle(e);
    let delta = a - d.last;
    if (delta > 180) delta -= 360;
    else if (delta < -180) delta += 360;
    d.last = a;
    d.turned += delta;
    angle.current += delta;
    apply();

    // Clockwise goes forward, counter-clockwise goes back.
    const wanted = d.startTime + (d.turned / 360) * SECONDS_PER_TURN;
    const target = clamp(wanted, 0, maxTime());
    if (target !== wanted) {
      // At the start or end: stop accumulating, so turning back responds right away.
      d.turned = ((target - d.startTime) / SECONDS_PER_TURN) * 360;
    }
    d.target = target;
    setScratch(target - d.startTime);

    const now = performance.now();
    if (now - lastSeek.current > 60) {
      lastSeek.current = now;
      latest.current.onSeek(target);
    }
  };

  const onEnd = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    latest.current.onSeek(d.target);
    setScratch(null);
  };

  return {
    platterRef,
    recordRef,
    scratch,
    handlers: { onPointerDown: onDown, onPointerMove: onMove, onPointerUp: onEnd, onPointerCancel: onEnd },
  };
}

/** Turntable: the record spins while playing; turn it by hand to move through the song. */
const Vinyl = (props: VinylProps) => {
  const { track, isPlaying } = props;
  const cover = track?.coverUrl;
  const { platterRef, recordRef, scratch, handlers } = useTurntable(props);

  return (
    <div className={`${styles.vinyl} ${isPlaying ? styles.playing : ""}`} aria-label="Tocadiscos">
      <div className={styles.deck} />
      <div
        ref={platterRef}
        className={`${styles.platter} ${scratch !== null ? styles.platterDragging : ""}`}
        title="Gira el disco para avanzar o retroceder"
        {...handlers}
      >
        <div ref={recordRef} className={styles.record}>
          <div className={styles.label}>
            {cover ? <img src={cover} alt="Carátula" draggable={false} /> : <Music size={36} />}
          </div>
        </div>
        <div className={styles.sheen} />
        <div className={styles.spindle} />
      </div>
      <svg className={styles.arm} viewBox="0 0 100 100" aria-hidden="true">
        <g className={styles.armG} style={{ transformOrigin: "86px 14px" }}>
          <rect x="83.5" y="1" width="5" height="9" rx="1.2" fill="#8a8d99" />
          <line x1="86" y1="12" x2="86" y2="68" stroke="#cfd2dc" strokeWidth="2" strokeLinecap="round" />
          <rect x="83.2" y="65" width="5.6" height="10" rx="1.2" fill="#e8e9ef" />
          <circle cx="86" cy="14" r="6.5" fill="#2b2d36" stroke="#6a6d7a" strokeWidth="1" />
          <circle cx="86" cy="14" r="2" fill="#9ea1ad" />
        </g>
      </svg>
      <div className={`${styles.status} ${scratch !== null ? styles.statusActive : ""}`} aria-live="polite">
        {scratch !== null ? (
          <>
            {scratch >= 0 ? <FastForward size={14} /> : <Rewind size={14} />}
            <span>
              {scratch >= 0 ? "+" : "−"}
              {fmtScratch(scratch)}
            </span>
          </>
        ) : (
          track && <span>Gira el disco para avanzar o retroceder</span>
        )}
      </div>
    </div>
  );
};

const HUB = 13;
const PACK_MAX = 46;
const REEL_L = { x: 132, y: 138 };
const REEL_R = { x: 268, y: 138 };
/** Velocidad de la cinta (unidades del dibujo por segundo): la bobina pequeña gira más rápido. */
const TAPE_SPEED = 120;

/** Casete JJMusik: la cinta pasa de la bobina izquierda a la derecha según avanza la canción. */
const Cassette = ({ track, isPlaying, progress }: { track: Track | null; isPlaying: boolean; progress: number }) => {
  const p = Math.min(1, Math.max(0, progress || 0));
  // Radios con el área de cinta repartida (como en una cinta de verdad).
  const area = PACK_MAX * PACK_MAX - HUB * HUB;
  const rL = Math.sqrt(HUB * HUB + area * (1 - p));
  const rR = Math.sqrt(HUB * HUB + area * p);
  const radii = useRef({ rL, rR });
  radii.current = { rL, rR };
  const hubL = useRef<SVGGElement>(null);
  const hubR = useRef<SVGGElement>(null);
  const angle = useRef({ l: 0, r: 0 });

  useEffect(() => {
    if (!isPlaying || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const { rL: a, rR: b } = radii.current;
      angle.current.l = (angle.current.l + (dt * TAPE_SPEED * 180) / (Math.PI * a)) % 360;
      angle.current.r = (angle.current.r + (dt * TAPE_SPEED * 180) / (Math.PI * b)) % 360;
      hubL.current?.setAttribute("transform", `rotate(${angle.current.l} ${REEL_L.x} ${REEL_L.y})`);
      hubR.current?.setAttribute("transform", `rotate(${angle.current.r} ${REEL_R.x} ${REEL_R.y})`);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  const cover = track?.coverUrl;
  const hub = (c: { x: number; y: number }, ref: React.RefObject<SVGGElement | null>) => (
    <g ref={ref}>
      <circle cx={c.x} cy={c.y} r={HUB} fill="url(#casHub)" stroke="#bdb9c4" strokeWidth="0.8" />
      <circle cx={c.x} cy={c.y} r="7.2" fill="#17161c" />
      {SPOKES.map((a) => (
        <rect
          key={a}
          x={c.x - 1.5}
          y={c.y - 7.4}
          width="3"
          height="3.4"
          rx="0.6"
          fill="#f1eff4"
          transform={`rotate(${a} ${c.x} ${c.y})`}
        />
      ))}
      <circle cx={c.x} cy={c.y} r="2" fill="#f1eff4" />
    </g>
  );
  const pack = (c: { x: number; y: number }, r: number) => (
    <g>
      <circle cx={c.x} cy={c.y} r={r} fill="url(#casTape)" />
      {r > HUB + 4 &&
        [0.45, 0.7, 0.9].map((k) => (
          <circle key={k} cx={c.x} cy={c.y} r={HUB + (r - HUB) * k} fill="none" stroke="rgba(255,220,190,0.07)" strokeWidth="0.8" />
        ))}
      <circle cx={c.x} cy={c.y} r={r} fill="none" stroke="rgba(0,0,0,0.45)" strokeWidth="1" />
    </g>
  );

  return (
    <div className={`${styles.cassette} ${isPlaying ? styles.playing : ""}`} aria-label="Casete">
      <svg viewBox="0 0 400 252" role="img" aria-label="Casete en reproducción">
        <defs>
          <linearGradient id="casBody" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" className={styles.cBodyTop} />
            <stop offset="100%" className={styles.cBodyBottom} />
          </linearGradient>
          <linearGradient id="casLabel" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#fbf6ea" />
            <stop offset="100%" stopColor="#efe6d2" />
          </linearGradient>
          <linearGradient id="casStripe" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" className={styles.cStripeA} />
            <stop offset="100%" className={styles.cStripeB} />
          </linearGradient>
          <radialGradient id="casTape" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#2a1a12" />
            <stop offset="60%" stopColor="#4a2f20" />
            <stop offset="100%" stopColor="#5c3b27" />
          </radialGradient>
          <radialGradient id="casHub" cx="40%" cy="35%" r="70%">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#cfccd6" />
          </radialGradient>
          <linearGradient id="casGlare" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fff" stopOpacity="0.16" />
            <stop offset="45%" stopColor="#fff" stopOpacity="0.03" />
            <stop offset="100%" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
          <clipPath id="casWindow">
            <rect x="88" y="108" width="224" height="60" rx="30" />
          </clipPath>
          <clipPath id="casCover">
            <rect x="40" y="48" width="50" height="50" rx="6" />
          </clipPath>
        </defs>

        {/* cuerpo de plástico */}
        <rect x="6" y="6" width="388" height="240" rx="16" fill="url(#casBody)" className={styles.cBody} />
        <rect x="12" y="12" width="376" height="228" rx="12" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1.5" />
        {[[22, 22], [378, 22], [22, 230], [378, 230], [200, 186]].map(([x, y]) => (
          <g key={`${x}${y}`}>
            <circle cx={x} cy={y} r="5" fill="#2e2c35" stroke="#5a5866" strokeWidth="1" />
            <path d={`M${x - 3} ${y} H${x + 3} M${x} ${y - 3} V${y + 3}`} stroke="#14131a" strokeWidth="1.3" strokeLinecap="round" />
          </g>
        ))}

        {/* etiqueta */}
        <rect x="28" y="20" width="344" height="156" rx="10" fill="url(#casLabel)" />
        <rect x="28" y="20" width="344" height="22" rx="10" fill="url(#casStripe)" />
        <rect x="28" y="32" width="344" height="10" fill="url(#casStripe)" />
        <rect x="28" y="42" width="344" height="2.5" fill="#1d1b22" opacity="0.18" />
        <text x="40" y="36" className={styles.cBrand}>
          <tspan className={styles.cBrandJJ}>JJ</tspan>Musik
        </text>
        <text x="360" y="36" textAnchor="end" className={styles.cSpec}>
          {track?.meta.lossless ? "HI-FI · TYPE IV" : "TYPE II · C-60"}
        </text>
        {cover ? (
          <image href={cover} x="40" y="48" width="50" height="50" preserveAspectRatio="xMidYMid slice" clipPath="url(#casCover)" />
        ) : (
          <rect x="40" y="48" width="50" height="50" rx="6" fill="#e2d8c3" />
        )}
        <foreignObject x="100" y="46" width="232" height="56">
          <div className={styles.cLabel}>
            <strong>{track?.meta.title ?? "Sin canción"}</strong>
            <span>{track?.meta.artist ?? "Elige una de la lista"}</span>
          </div>
        </foreignObject>
        <g>
          <rect x="342" y="52" width="20" height="20" rx="4" fill="none" stroke="#2a2433" strokeWidth="1.5" />
          <text x="352" y="67" textAnchor="middle" className={styles.cSide}>A</text>
        </g>

        {/* ventana con la cinta */}
        <rect x="88" y="108" width="224" height="60" rx="30" fill="#0c0b10" />
        <g clipPath="url(#casWindow)">
          {pack(REEL_L, rL)}
          {pack(REEL_R, rR)}
          {hub(REEL_L, hubL)}
          {hub(REEL_R, hubR)}
          {/* marcas de cantidad de cinta */}
          {[0, 1, 2, 3, 4].map((i) => (
            <line key={i} x1={180 + i * 10} x2={180 + i * 10} y1="111" y2={i % 2 ? 116 : 119} stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
          ))}
          <rect x="88" y="108" width="224" height="60" rx="30" fill="url(#casGlare)" />
        </g>
        <rect x="88" y="108" width="224" height="60" rx="30" fill="none" stroke="#3a3844" strokeWidth="2" />

        {/* parte de abajo: cabezal, rodillos y la cinta que pasa */}
        <path d="M100 246 L116 200 H284 L300 246 Z" fill="#17161c" stroke="#3a3844" strokeWidth="1.5" />
        <line x1="116" y1="204" x2="284" y2="204" stroke="#5c3b27" strokeWidth="2.2" />
        <circle cx="132" cy="226" r="7" fill="#07070b" stroke="#3a3844" />
        <circle cx="268" cy="226" r="7" fill="#07070b" stroke="#3a3844" />
        <rect x="190" y="207" width="20" height="9" rx="2" fill="#6b5b4b" />
        <rect x="156" y="236" width="10" height="7" rx="1.5" fill="#07070b" />
        <rect x="234" y="236" width="10" height="7" rx="1.5" fill="#07070b" />

        {/* brillo del plástico */}
        <path d="M6 22 Q6 6 22 6 H190 L70 246 H22 Q6 246 6 230 Z" fill="url(#casGlare)" pointerEvents="none" />
      </svg>
    </div>
  );
};

export const PlayerArt = ({ design, track, isPlaying, progress, currentTime, duration, onSeek }: Props) => {
  const cover = track?.coverUrl;
  const playing = isPlaying ? styles.playing : "";

  if (design === "vinyl") {
    return (
      <Vinyl
        track={track}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        onSeek={onSeek}
      />
    );
  }

  if (design === "cassette") {
    return <Cassette track={track} isPlaying={isPlaying} progress={progress} />;
  }

  // classic and minimal share the cover; minimal is just smaller.
  return (
    <div
      className={`${styles.cover} ${design === "minimal" ? styles.mini : ""} ${playing}`}
    >
      {cover ? <img src={cover} alt="Carátula" /> : <Music size={design === "minimal" ? 32 : 72} />}
      {design === "classic" && <CoverHdButton track={track} />}
    </div>
  );
};
