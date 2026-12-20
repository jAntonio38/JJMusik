import { useEffect, useRef, useState } from "react";
import { FastForward, Music, Rewind } from "lucide-react";
import type { Track } from "../helpers/usePlayer";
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
    const p = Math.min(1, Math.max(0, progress));
    const leftR = 24 - 12 * p;
    const rightR = 12 + 12 * p;
    const reel = (cx: number, r: number, key: string) => (
      <g key={key}>
        <circle cx={cx} cy="182" r={r} fill="#3a2a22" />
        <g className={styles.reel} style={{ transformOrigin: `${cx}px 182px` }}>
          <circle cx={cx} cy="182" r="11" fill="#ecebf1" />
          {SPOKES.map((a) => (
            <rect
              key={a}
              x={cx - 1.6}
              y="172"
              width="3.2"
              height="6"
              rx="1"
              fill="#22212b"
              transform={`rotate(${a} ${cx} 182)`}
            />
          ))}
          <circle cx={cx} cy="182" r="3" fill="#22212b" />
        </g>
      </g>
    );
    return (
      <div className={`${styles.cassette} ${playing}`} aria-label="Casete">
        <svg viewBox="0 0 400 260" role="img" aria-label="Casete en reproducción">
          <rect x="10" y="10" width="380" height="240" rx="18" className={styles.cBody} />
          {[[28, 28], [372, 28], [28, 232], [372, 232]].map(([x, y]) => (
            <circle key={`${x}${y}`} cx={x} cy={y} r="4" className={styles.cScrew} />
          ))}
          <rect x="34" y="28" width="332" height="120" rx="8" fill="#f2ead8" />
          <rect x="34" y="28" width="332" height="24" rx="8" className={styles.cStripe} />
          <rect x="34" y="44" width="332" height="8" className={styles.cStripe} />
          <foreignObject x="44" y="56" width="312" height="88">
            <div className={styles.cLabel}>
              {cover && <img src={cover} alt="" />}
              <div className={styles.cText}>
                <strong>{track?.meta.title ?? "Sin canción"}</strong>
                <span>{track?.meta.artist ?? "Elige una de la lista"}</span>
              </div>
            </div>
          </foreignObject>
          <rect x="84" y="156" width="232" height="52" rx="26" fill="#0b0a10" stroke="#4a4958" strokeWidth="2" />
          {reel(140, leftR, "l")}
          {reel(260, rightR, "r")}
          <path d="M110 250 L124 214 H276 L290 250 Z" className={styles.cBase} />
          <circle cx="150" cy="236" r="4" fill="#07070b" />
          <circle cx="250" cy="236" r="4" fill="#07070b" />
        </svg>
      </div>
    );
  }

  // classic and minimal share the cover; minimal is just smaller.
  return (
    <div
      className={`${styles.cover} ${design === "minimal" ? styles.mini : ""} ${playing}`}
    >
      {cover ? <img src={cover} alt="Carátula" /> : <Music size={design === "minimal" ? 32 : 72} />}
    </div>
  );
};
