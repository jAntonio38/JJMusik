import { useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlignLeft,
  AudioWaveform,
  ChevronRight,
  FastForward,
  Heart,
  ListMusic,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Rewind,
  Shuffle,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Slider } from "./Slider";
import { SongMenuButton } from "./SongMenu";
import { fmtScratch, useTurntable } from "./PlayerArt";
import { ambientVars, fmt, OutputName, qualityLabel, type AmbientTab } from "./AmbientStage";
import type { Player } from "../helpers/usePlayer";
import type { CoverPalette } from "../helpers/coverColors";
import type { InfoKind } from "../helpers/trackInfo";
import { hasNativeAudioInfo } from "../app/audioOut";
import { useCoverSwipe } from "../helpers/useCoverSwipe";
import styles from "./VinylStage.module.css";

interface Props {
  player: Player;
  palette: CoverPalette | null;
  onInfo: (kind: InfoKind) => void;
  onTab: (tab: AmbientTab) => void;
}

// El brazo se dibuja en las medidas del propio disco: el disco va de -50 a 50.
const PIVOT = { x: 44, y: -16 };
const ARM = 44;
/** Ángulos del brazo: apartado, en el primer surco y en el último. */
const REST = -3;
const OUTER = 9.3;
const INNER = 41;

/**
 * Diseño Vinilo de JJMusik: un disco enorme que se sale por la izquierda, con el brazo
 * avanzando por los surcos según avanza la canción, y los controles en columna a la derecha.
 */
export const VinylStage = ({ player, palette, onInfo, onTab }: Props) => {
  const { current, isPlaying, currentTime, duration, volume, muted, queue, shuffle, repeat } = player;
  const fav = !!current && player.favorites.includes(current.id);
  const VolIcon = muted || volume === 0 ? VolumeX : Volume1;
  const [scrub, setScrub] = useState<number | null>(null);
  const shown = scrub ?? currentTime;

  // En Vinilo el disco ya se arrastra (scratch): se desliza el título para cambiar de canción.
  const swipe = useCoverSwipe({ onNext: player.next, onPrev: player.previous, enabled: !!current && queue.length > 1 });
  const { platterRef, recordRef, scratch, handlers } = useTurntable({
    track: current,
    isPlaying,
    currentTime,
    duration,
    onSeek: player.seek,
  });

  // El disco sube por detrás de la cabecera hasta arriba de la pantalla.
  const root = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const el = root.current;
      if (el) setLift(Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY)));
    };
    measure();
    window.addEventListener("resize", measure);
    const t = window.setTimeout(measure, 400);
    return () => {
      window.removeEventListener("resize", measure);
      window.clearTimeout(t);
    };
  }, []);

  const lyricLine = useMemo(() => {
    const lines = current?.meta.lyrics?.lines;
    if (!lines) return null;
    let text = "";
    for (const l of lines) {
      if (l.time > currentTime + 0.2) break;
      text = l.text;
    }
    return text || lines.find((l) => l.text)?.text || null;
  }, [current, currentTime]);

  const progress = duration > 0 ? Math.min(1, Math.max(0, shown / duration)) : 0;
  // La aguja va del borde hacia el centro con la canción; sin canción, se aparta.
  const armAngle = current ? OUTER + (INNER - OUTER) * progress : REST;
  const quality = current ? qualityLabel(current) : null;

  return (
    <div
      ref={root}
      className={`${styles.vst} ${isPlaying ? styles.playing : ""}`}
      style={{ ...ambientVars(palette), ["--lift" as string]: `${lift}px` }}
    >
      <div className={styles.deck}>
        <div
          ref={platterRef}
          className={`${styles.platter} ${scratch !== null ? styles.dragging : ""}`}
          title="Gira el disco para avanzar o retroceder"
          {...handlers}
        >
          <div ref={recordRef} className={styles.record}>
            <div className={styles.grooves} />
            <div className={styles.ring} />
            <div className={styles.label}>
              {current?.coverUrl ? (
                <img src={current.coverUrl} alt="Carátula" draggable={false} />
              ) : (
                <Music size={56} />
              )}
            </div>
          </div>
          <div className={styles.sheen} />
          <div className={styles.spindle} />
        </div>

        <svg className={styles.arm} viewBox="-50 -50 100 100" aria-hidden="true">
          <rect
            className={styles.plinth}
            x={PIVOT.x - 5.2}
            y={PIVOT.y - 9.5}
            width="10.4"
            height="19"
            rx="3.4"
          />
          <g
            className={styles.armG}
            style={{ transform: `rotate(${armAngle}deg)`, transformOrigin: `${PIVOT.x}px ${PIVOT.y}px` }}
          >
            {/* contrapeso */}
            <rect x={PIVOT.x - 2.5} y={PIVOT.y - 12.5} width="5" height="7.5" rx="1.3" className={styles.weight} />
            <rect x={PIVOT.x - 2.5} y={PIVOT.y - 9.6} width="5" height="0.7" fill="#9a9ea8" />
            {/* tubo */}
            <line
              x1={PIVOT.x}
              y1={PIVOT.y}
              x2={PIVOT.x}
              y2={PIVOT.y + ARM - 7}
              className={styles.tube}
            />
            <line
              x1={PIVOT.x - 0.25}
              y1={PIVOT.y + 4}
              x2={PIVOT.x - 0.25}
              y2={PIVOT.y + ARM - 8}
              className={styles.tubeShine}
            />
            {/* cápsula, algo girada hacia dentro como en los brazos de verdad */}
            <g transform={`rotate(20 ${PIVOT.x} ${PIVOT.y + ARM - 7})`}>
              <rect x={PIVOT.x - 0.9} y={PIVOT.y + ARM - 8.6} width="1.8" height="2.2" rx="0.4" fill="#c9ccd3" />
              <rect x={PIVOT.x - 1.7} y={PIVOT.y + ARM - 6.8} width="3.4" height="6.2" rx="0.8" className={styles.shell} />
              <circle cx={PIVOT.x - 0.6} cy={PIVOT.y + ARM - 5.6} r="0.35" fill="#c9ccd3" />
              <circle cx={PIVOT.x + 0.6} cy={PIVOT.y + ARM - 5.6} r="0.35" fill="#c9ccd3" />
              <path
                d={`M ${PIVOT.x - 1.7} ${PIVOT.y + ARM - 4.5} q -3 0.4 -3.2 3.4`}
                className={styles.lift}
              />
            </g>
            {/* eje */}
            <circle cx={PIVOT.x} cy={PIVOT.y} r="3.6" className={styles.bearing} />
            <circle cx={PIVOT.x} cy={PIVOT.y} r="1.5" fill="#33363d" />
            <circle cx={PIVOT.x} cy={PIVOT.y + 3.6} r="0.7" fill="#33363d" />
          </g>
        </svg>
      </div>

      <div className={styles.spacer} />

      <div className={styles.row}>
        <div
          className={styles.info}
          ref={(n) => {
            swipe.zoneRef.current = n;
          }}
          {...swipe.bind}
        >
          {scratch !== null && (
            <span className={styles.scratch}>
              {scratch >= 0 ? <FastForward size={14} /> : <Rewind size={14} />}
              {scratch >= 0 ? "+" : "−"}
              {fmtScratch(scratch)}
            </span>
          )}
          {current ? (
            <>
              <button type="button" className={styles.title} onClick={() => onInfo("song")}>
                {current.meta.title}
              </button>
              <button type="button" className={styles.artist} onClick={() => onInfo("artist")}>
                {current.meta.artist}
              </button>
              <button type="button" className={styles.from} onClick={() => onTab("queue")}>
                Sonando desde {player.activeListName}
              </button>
            </>
          ) : (
            <>
              <span className={styles.title}>Nada en reproducción</span>
              <span className={styles.artist}>Elige una canción de la lista</span>
            </>
          )}
          {lyricLine && (
            <button type="button" className={styles.line} onClick={() => onTab("lyrics")}>
              <span>{lyricLine}</span>
              <ChevronRight size={18} />
            </button>
          )}
        </div>

        <div className={styles.column}>
          {current && <SongMenuButton track={current} className={styles.btn} size={20} />}
          {current && (
            <button
              type="button"
              className={`${styles.btn} ${fav ? styles.favOn : ""}`}
              aria-label={fav ? "Quitar de favoritas" : "Añadir a favoritas"}
              aria-pressed={fav}
              onClick={() => player.toggleFavorite(current.id)}
            >
              <Heart size={20} fill={fav ? "currentColor" : "none"} />
            </button>
          )}
          <button type="button" className={styles.btn} aria-label="Anterior" onClick={player.previous}>
            <Rewind size={22} fill="currentColor" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className={`${styles.btn} ${styles.play}`}
            aria-label={isPlaying ? "Pausa" : "Reproducir"}
            onClick={player.togglePlay}
            disabled={queue.length === 0}
          >
            {isPlaying ? (
              <Pause size={24} fill="currentColor" strokeWidth={1.5} />
            ) : (
              <Play size={24} fill="currentColor" strokeWidth={1.5} />
            )}
          </button>
          <button type="button" className={styles.btn} aria-label="Siguiente" onClick={player.next}>
            <FastForward size={22} fill="currentColor" strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div className={styles.lower}>
        <div className={styles.progress}>
          <button
            type="button"
            className={`${styles.mode} ${shuffle ? styles.modeOn : ""}`}
            aria-label="Aleatorio"
            aria-pressed={shuffle}
            onClick={() => player.setShuffle(!shuffle)}
          >
            <Shuffle size={16} />
          </button>
          <div className={styles.bar}>
            <Slider
              value={[Math.min(shown, duration || 0)]}
              max={duration || 1}
              step={0.1}
              disabled={!current}
              onValueChange={([v]) => setScrub(v)}
              onValueCommit={([v]) => {
                player.seek(v);
                setScrub(null);
              }}
              aria-label="Progreso"
            />
            <div className={styles.times}>
              <span>{fmt(shown)}</span>
              {quality ? <span className={styles.quality}>{quality}</span> : <span />}
              <span>-{fmt(Math.max(0, (duration || 0) - shown))}</span>
            </div>
          </div>
          <button
            type="button"
            className={`${styles.mode} ${repeat !== "off" ? styles.modeOn : ""}`}
            aria-label={`Repetir: ${repeat}`}
            onClick={player.cycleRepeat}
          >
            {repeat === "one" ? <Repeat1 size={16} /> : <Repeat size={16} />}
          </button>
        </div>

        <div className={styles.vol}>
          <button
            type="button"
            className={styles.volBtn}
            aria-label={muted ? "Activar sonido" : "Silenciar"}
            onClick={() => player.setMuted(!muted)}
          >
            <VolIcon size={18} fill="currentColor" />
          </button>
          <Slider
            value={[muted ? 0 : volume]}
            max={1}
            step={0.01}
            onValueChange={([v]) => {
              player.setMuted(false);
              player.setVolume(v);
            }}
            aria-label="Volumen"
          />
          <Volume2 size={19} fill="currentColor" className={styles.volMax} />
        </div>

        <div className={styles.bottom}>
          <button type="button" aria-label="Letra" onClick={() => onTab("lyrics")}>
            <AlignLeft size={22} />
          </button>
          <button type="button" aria-label="Visualizador" onClick={() => onTab("viz")}>
            <AudioWaveform size={22} />
          </button>
          <button type="button" aria-label="Salida de audio" onClick={() => onTab("output")}>
            <Activity size={22} />
          </button>
          <button type="button" aria-label="Lista en reproducción" onClick={() => onTab("queue")}>
            <ListMusic size={22} />
          </button>
        </div>
        {hasNativeAudioInfo && <OutputName className={styles.device} onClick={() => onTab("output")} />}
      </div>
    </div>
  );
};
