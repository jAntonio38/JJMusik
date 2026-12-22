import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlignLeft,
  AudioWaveform,
  Bluetooth,
  ChevronRight,
  FastForward,
  Headphones,
  Heart,
  ListMusic,
  Music,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Rewind,
  Shuffle,
  Smartphone,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { Slider } from "./Slider";
import { SongMenuButton } from "./SongMenu";
import { CoverHdButton } from "./CoverHd";
import type { Player, Track } from "../helpers/usePlayer";
import type { CoverPalette } from "../helpers/coverColors";
import type { InfoKind } from "../helpers/trackInfo";
import { hasNativeAudioInfo, useNativeAudioInfo } from "../app/audioOut";
import { useCoverSwipe } from "../helpers/useCoverSwipe";
import styles from "./AmbientStage.module.css";

export type AmbientTab = "lyrics" | "viz" | "queue" | "output";

interface Props {
  player: Player;
  palette: CoverPalette | null;
  onInfo: (kind: InfoKind) => void;
  onTab: (tab: AmbientTab) => void;
}

export const fmt = (s: number) => {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, "0")}`;
};

/** Paints the stage with the cover's own colors: light on top, deep at the bottom. */
export const ambientVars = (p: CoverPalette | null): React.CSSProperties => {
  const vars: Record<string, string> = p
    ? {
        "--amb-light": p.light,
        "--amb-mid": p.mid,
        "--amb-deep": p.deep,
        "--amb-base": p.base,
        "--amb-accent": p.accent,
        "--glow": p.accent,
      }
    : {
        // No cover: a quiet violet night (literal colors: .amb redefines --primary).
        "--amb-light": "hsl(265, 60%, 88%)",
        "--amb-mid": "hsl(265, 35%, 42%)",
        "--amb-deep": "hsl(265, 30%, 7%)",
        "--amb-base": "hsl(285, 60%, 28%)",
        "--amb-accent": "hsl(285, 85%, 80%)",
      };
  return vars as React.CSSProperties;
};

const channelsLabel = (n?: number) =>
  !n ? null : n === 1 ? "mono" : n === 2 ? "estéreo" : `${n} canales`;

/** "FLAC · 96.0 kHz · 24 bits · estéreo" */
function techLine(t: Track) {
  const m = t.meta;
  return [
    m.codec,
    m.sampleRate ? `${(m.sampleRate / 1000).toFixed(1)} kHz` : null,
    m.bitDepth ? `${m.bitDepth} bits` : null,
    !m.lossless && m.bitrate ? `${Math.round(m.bitrate / 1000)} kbps` : null,
    channelsLabel(m.channels),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Lo que se lee en medio, bajo la barra: Dolby Atmos, Hi-Res, Sin pérdida… */
export function qualityLabel(t: Track) {
  const m = t.meta;
  if (m.dolby) return m.dolby;
  if (m.lossless && ((m.sampleRate ?? 0) > 48000 || (m.bitDepth ?? 0) > 16)) return "Hi-Res Lossless";
  if (m.lossless) return "Sin pérdida";
  return null;
}

const OUT_NAMES: Record<string, string> = {
  speaker: "Altavoz del teléfono",
  wired: "Auriculares con cable",
  usb: "DAC USB",
  bluetooth: "Bluetooth",
  ble: "Bluetooth LE Audio",
  hdmi: "HDMI",
};

/** Dónde suena ahora (solo en la app de Android). */
export const OutputName = ({ onClick, className }: { onClick: () => void; className?: string }) => {
  const [nat] = useNativeAudioInfo();
  if (!nat) return null;
  const bt = !!nat.routeIsBluetooth || nat.device?.type === "bluetooth" || nat.device?.type === "ble";
  const kind = nat.device?.type ?? (bt ? "bluetooth" : "speaker");
  const name =
    bt || kind === "usb"
      ? nat.device?.name || nat.codec?.device || nat.routeName || OUT_NAMES[kind]
      : (OUT_NAMES[kind] ?? "Salida");
  const Icon = bt ? Bluetooth : kind === "speaker" ? Smartphone : Headphones;
  return (
    <button type="button" className={className ?? styles.device} onClick={onClick}>
      <Icon size={13} /> {name}
    </button>
  );
};

export const AmbientStage = ({ player, palette, onInfo, onTab }: Props) => {
  const { current, isPlaying, currentTime, duration, volume, muted, queue, shuffle, repeat } = player;
  const [scrub, setScrub] = useState<number | null>(null);
  const shown = scrub ?? currentTime;
  const fav = !!current && player.favorites.includes(current.id);
  const VolIcon = muted || volume === 0 ? VolumeX : Volume1;

  // En el teléfono la portada sube hasta arriba de la pantalla, por detrás de la cabecera.
  const root = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    const measure = () => {
      const el = root.current;
      if (!el) return;
      setLift(Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY)));
    };
    measure();
    window.addEventListener("resize", measure);
    const t = window.setTimeout(measure, 400);
    return () => {
      window.removeEventListener("resize", measure);
      window.clearTimeout(t);
    };
  }, []);

  // La portada nueva entra con un fundido suave.
  const [artKey, setArtKey] = useState(current?.coverUrl ?? "");
  useEffect(() => setArtKey(current?.coverUrl ?? ""), [current?.coverUrl]);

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

  // Deslizar la portada cambia de canción.
  const swipe = useCoverSwipe({ onNext: player.next, onPrev: player.previous, enabled: !!current && queue.length > 1 });

  const quality = current ? qualityLabel(current) : null;
  const pct = duration ? Math.min(100, (Math.min(shown, duration) / duration) * 100) : 0;

  return (
    <div
      ref={root}
      className={styles.amb}
      style={{ ...ambientVars(palette), ["--lift" as string]: `${lift}px` }}
    >
      <div className={styles.hero} aria-hidden={!current?.coverUrl} {...swipe.bind}>
        <div
          key={artKey}
          ref={(n) => {
            swipe.targetRef.current = n;
          }}
          className={`${styles.art} ${isPlaying ? styles.artPlaying : ""}`}
        >
          {current?.coverUrl ? (
            <img src={current.coverUrl} alt="Carátula" draggable={false} />
          ) : (
            <Music size={72} />
          )}
        </div>
      </div>

      <div className={styles.swipeZone} aria-hidden="true" {...swipe.bind} />
      <div className={styles.hdSpot}>
        <CoverHdButton track={current} />
      </div>

      <div className={styles.lower}>
        {current && (
          <p className={styles.tech}>
            <AudioWaveform size={13} />
            <span>{techLine(current)}</span>
          </p>
        )}

        <div className={styles.head}>
          <div className={styles.titles}>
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
          </div>
          {current && (
            <div className={styles.headBtns}>
              <button
                type="button"
                className={`${styles.round} ${fav ? styles.roundOn : ""}`}
                aria-label={fav ? "Quitar de favoritas" : "Añadir a favoritas"}
                aria-pressed={fav}
                onClick={() => player.toggleFavorite(current.id)}
              >
                <Heart size={18} fill={fav ? "currentColor" : "none"} />
              </button>
              <SongMenuButton track={current} className={styles.round} size={20} />
            </div>
          )}
        </div>

        {lyricLine && (
          <button type="button" className={styles.line} onClick={() => onTab("lyrics")}>
            <span>{lyricLine}</span>
            <ChevronRight size={16} />
          </button>
        )}

        <div className={styles.bar} style={{ ["--pct" as string]: `${pct}%` }}>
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
            {quality ? (
              <span className={styles.quality}>
                <span className={styles.qualityDot} aria-hidden="true" />
                {quality}
              </span>
            ) : (
              <span />
            )}
            <span>-{fmt(Math.max(0, (duration || 0) - shown))}</span>
          </div>
        </div>

        <div className={styles.transport}>
          <button
            type="button"
            className={`${styles.mode} ${shuffle ? styles.modeOn : ""}`}
            aria-label="Aleatorio"
            aria-pressed={shuffle}
            onClick={() => player.setShuffle(!shuffle)}
          >
            <Shuffle size={18} />
          </button>
          <button type="button" className={styles.skip} aria-label="Anterior" onClick={player.previous}>
            <Rewind size={38} fill="currentColor" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className={`${styles.play} ${isPlaying ? styles.playOn : ""}`}
            aria-label={isPlaying ? "Pausa" : "Reproducir"}
            onClick={player.togglePlay}
            disabled={queue.length === 0}
          >
            {isPlaying ? (
              <Pause size={44} fill="currentColor" strokeWidth={1.5} />
            ) : (
              <Play size={44} fill="currentColor" strokeWidth={1.5} />
            )}
          </button>
          <button type="button" className={styles.skip} aria-label="Siguiente" onClick={player.next}>
            <FastForward size={38} fill="currentColor" strokeWidth={1.5} />
          </button>
          <button
            type="button"
            className={`${styles.mode} ${repeat !== "off" ? styles.modeOn : ""}`}
            aria-label={`Repetir: ${repeat}`}
            onClick={player.cycleRepeat}
          >
            {repeat === "one" ? <Repeat1 size={18} /> : <Repeat size={18} />}
          </button>
        </div>

        <div className={styles.vol}>
          <button
            type="button"
            className={styles.volBtn}
            aria-label={muted ? "Activar sonido" : "Silenciar"}
            onClick={() => player.setMuted(!muted)}
          >
            <VolIcon size={17} fill="currentColor" />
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
          <Volume2 size={18} fill="currentColor" className={styles.volMax} />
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
        {hasNativeAudioInfo && <OutputName onClick={() => onTab("output")} />}
      </div>
    </div>
  );
};
