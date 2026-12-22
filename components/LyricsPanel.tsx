import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronDown,
  Languages,
  Loader2,
  LocateFixed,
  Maximize2,
  MoreHorizontal,
  Music,
  Pause,
  Play,
  Search,
  SkipBack,
  SkipForward,
  Upload,
} from "lucide-react";
import { Button } from "./Button";
import { Input } from "./Input";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import { WaveProgress } from "./WaveProgress";
import { onBackButton } from "../app/nativeShell";
import type { CoverPalette } from "../helpers/coverColors";
import type { Lyrics } from "../helpers/parseLrc";
import { TARGET_LANGS } from "../helpers/translateLyrics";
import styles from "./LyricsPanel.module.css";

interface Props {
  lyrics?: Lyrics;
  hasTrack: boolean;
  currentTime: number;
  searching: boolean;
  onSeek: (t: number) => void;
  onSearch: () => void;
  onPickFile: (file: File) => void;
  targetLang: string;
  onTargetLang: (code: string) => void;
  email: string;
  onEmail: (email: string) => void;
  translating: { done: number; total: number } | null;
  onTranslate: () => void;
  showTranslation: boolean;
  onShowTranslation: (show: boolean) => void;
  palette: CoverPalette | null;
  title?: string;
  artist?: string;
  coverUrl?: string;
  duration: number;
  playing: boolean;
  analyser: AnalyserNode | null;
  onToggle: () => void;
  onNext: () => void;
  onPrevious: () => void;
}

/** La tarjeta toma los colores de la portada; sin portada, los del tema. */
const cardVars = (p: CoverPalette | null) =>
  (p
    ? { "--ly-1": p.base, "--ly-2": p.accent2, "--ly-3": p.deep, "--ly-hi": p.accent }
    : {}) as React.CSSProperties;

/**
 * Cuánto de la línea se ha cantado (0 a 1). Las letras solo traen el inicio de cada línea,
 * así que se calcula con la siguiente; si queda un silencio largo, la línea termina antes.
 */
function sung(text: string, start: number, end: number, now: number) {
  const words = text.split(/\s+/).length;
  const len = Math.max(0.6, Math.min((end - start) * 0.94, words * 0.55 + 1));
  return Math.min(1, Math.max(0, (now + 0.2 - start) / len));
}

const SOURCES: Record<Lyrics["source"], string> = {
  archivo: "Letra del archivo",
  lrc: "Letra de un archivo .lrc",
  lrclib: "Letra de LRCLIB",
};

export const LyricsPanel = ({
  lyrics,
  hasTrack,
  currentTime,
  searching,
  onSeek,
  onSearch,
  onPickFile,
  targetLang,
  onTargetLang,
  email,
  onEmail,
  translating,
  onTranslate,
  showTranslation,
  onShowTranslation,
  palette,
  title,
  artist,
  coverUrl,
  duration,
  playing,
  analyser,
  onToggle,
  onNext,
  onPrevious,
}: Props) => {
  const [full, setFull] = useState(false);
  const [away, setAway] = useState(false);
  const [scrub, setScrub] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLButtonElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const userScrollUntil = useRef(0);

  const lines = lyrics?.lines;
  const translation = lyrics?.translations?.[targetLang];
  const showTr = showTranslation && !!translation;
  let active = -1;
  if (lines) {
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].time <= currentTime + 0.2) active = i;
      else break;
    }
  }

  const follow = useCallback((smooth: boolean) => {
    const box = boxRef.current;
    if (!box) return;
    const el = activeRef.current;
    box.scrollTo({
      top: el ? el.offsetTop - box.clientHeight * 0.36 : 0,
      behavior: smooth ? "smooth" : "instant",
    });
  }, []);

  useEffect(() => {
    if (Date.now() < userScrollUntil.current) return;
    setAway(false);
    follow(true);
  }, [active, follow]);
  // Al abrir, cambiar de canción o ampliar, va directo a su lugar.
  useEffect(() => {
    userScrollUntil.current = 0;
    setAway(false);
    follow(false);
  }, [lyrics, full, follow]);

  const pauseAutoScroll = () => {
    userScrollUntil.current = Date.now() + 5000;
    if (lines) setAway(true);
  };
  const back = () => {
    userScrollUntil.current = 0;
    setAway(false);
    follow(true);
  };

  // Pantalla completa: se cierra con Atrás y Escape, y también si la canción nueva no trae letra.
  useEffect(() => {
    if (!full) return;
    const close = () => setFull(false);
    const off = onBackButton(close);
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("[data-radix-popper-content-wrapper]")) close();
    };
    window.addEventListener("keydown", key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      off();
      window.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
    };
  }, [full]);
  useEffect(() => {
    if (!hasTrack) setFull(false);
  }, [hasTrack]);

  const progress =
    translating && translating.total > 0
      ? Math.round((translating.done / translating.total) * 100)
      : 0;

  const findBtns = (
    <>
      <Button size="sm" variant={lyrics ? "ghost" : "primary"} onClick={onSearch} disabled={searching || !hasTrack}>
        {searching ? <Loader2 size={14} className={styles.spin} /> : <Search size={14} />}
        {lyrics?.lines ? "Buscar otra" : "Buscar en línea"}
      </Button>
      <Button size="sm" variant={lyrics ? "ghost" : "outline"} onClick={() => fileRef.current?.click()} disabled={!hasTrack}>
        <Upload size={14} /> Cargar .lrc
      </Button>
    </>
  );

  const fileInput = (
    <input
      ref={fileRef}
      type="file"
      accept=".lrc,.txt"
      className={styles.hidden}
      onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f) onPickFile(f);
      }}
    />
  );

  const actions = (
    <div className={styles.tools}>
      {lyrics && (
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className={`${styles.tool} ${showTr ? styles.toolOn : ""}`} aria-label="Traducir letra">
              {translating ? <Loader2 size={16} className={styles.spin} /> : <Languages size={16} />}
              {translating ? `${progress}%` : "Traducir"}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className={styles.trPop}>
            <strong>Traducir letra</strong>
            <label className={styles.field}>
              <span>Idioma</span>
              <select
                className={styles.select}
                value={targetLang}
                onChange={(e) => onTargetLang(e.target.value)}
              >
                {TARGET_LANGS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.label}
                  </option>
                ))}
              </select>
            </label>
            <Button size="sm" onClick={onTranslate} disabled={!!translating}>
              {translation ? "Traducir de nuevo" : "Traducir"}
            </Button>
            {translation && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => onShowTranslation(!showTranslation)}
              >
                {showTranslation ? "Ocultar traducción" : "Mostrar traducción"}
              </Button>
            )}
            <label className={styles.field}>
              <span>Correo (opcional, amplía el límite diario)</span>
              <Input
                type="email"
                value={email}
                onChange={(e) => onEmail(e.target.value)}
                placeholder="tu@correo.com"
              />
            </label>
            <small className={styles.hint}>
              El texto de la letra se envía a MyMemory, un traductor gratuito con límite
              diario. En Chrome con idiomas instalados se traduce en tu dispositivo.
            </small>
          </PopoverContent>
        </Popover>
      )}
      {lyrics && (
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className={styles.tool} aria-label="Más opciones de la letra">
              {searching ? <Loader2 size={17} className={styles.spin} /> : <MoreHorizontal size={17} />}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className={styles.morePop}>
            {findBtns}
            <small className={styles.hint}>
              {SOURCES[lyrics.source]}
              {!lines && " · sin sincronizar"}
            </small>
          </PopoverContent>
        </Popover>
      )}
      {!full && (
        <button type="button" className={styles.tool} aria-label="Letra a pantalla completa" onClick={() => setFull(true)}>
          <Maximize2 size={16} />
        </button>
      )}
    </div>
  );

  const plainLines = lines || !lyrics ? null : (lyrics.plain ?? "").split("\n");

  const none = (
    <div className={styles.empty}>
      <span className={styles.emptyIcon} aria-hidden="true">
        <Music size={26} />
      </span>
      <p>{hasTrack ? "Esta canción no tiene letra guardada." : "Elige una canción para ver su letra."}</p>
      {hasTrack && (
        <>
          <small>Al buscar en línea se envía el título y el artista a LRCLIB, una base de letras gratuita.</small>
          <div className={styles.emptyBtns}>{findBtns}</div>
        </>
      )}
    </div>
  );

  const body = !lyrics ? (
    none
  ) : (
    <div className={styles.stage}>
      <div ref={boxRef} className={styles.box} onWheel={pauseAutoScroll} onTouchMove={pauseAutoScroll}>
        {lines ? (
          <div className={styles.lines}>
            {lines.map((l, i) => {
              const on = i === active;
              const near = active >= 0 && Math.abs(i - active) <= 2;
              const end = lines[i + 1]?.time ?? (duration || l.time + 5);
              const fill = on ? sung(l.text, l.time, end, currentTime) : 0;
              return (
                <button
                  key={`${l.time}-${i}`}
                  ref={on ? activeRef : undefined}
                  type="button"
                  aria-current={on ? "true" : undefined}
                  className={`${styles.line} ${on ? styles.active : i < active ? styles.past : ""} ${near ? styles.near : ""}`}
                  onClick={() => {
                    userScrollUntil.current = 0;
                    onSeek(l.time);
                  }}
                >
                  {l.text ? (
                    <span className={styles.words}>
                      <span style={on ? { backgroundSize: `${(fill * 100).toFixed(1)}% 100%, 100% 100%` } : undefined}>{l.text}</span>
                    </span>
                  ) : (
                    <span className={styles.rest} aria-label="Solo música">
                      {[0, 1, 2].map((d) => (
                        <i
                          key={d}
                          style={on ? { opacity: 0.3 + 0.7 * Math.min(1, Math.max(0, ((currentTime - l.time) / Math.max(0.5, end - l.time)) * 3 - d)) } : undefined}
                        />
                      ))}
                    </span>
                  )}
                  {showTr && translation[i] && <span className={styles.tr}>{translation[i]}</span>}
                </button>
              );
            })}
          </div>
        ) : (
          <div className={styles.plain}>
            {plainLines?.map((text, i) => (
              <p key={i} className={styles.plainLine}>
                {text || "\u00a0"}
                {showTr && translation[i] && <span className={styles.tr}>{translation[i]}</span>}
              </p>
            ))}
          </div>
        )}
      </div>
      {away && active >= 0 && (
        <button type="button" className={styles.back} onClick={back}>
          <LocateFixed size={15} /> Volver a la letra
        </button>
      )}
    </div>
  );

  if (full) {
    return createPortal(
      <div className={`${styles.card} ${styles.full}`} style={cardVars(palette)} role="dialog" aria-modal="true" aria-label="Letra">
        <header className={styles.fullHead}>
          {coverUrl ? <img src={coverUrl} alt="" /> : <span className={styles.noCover}><Music size={18} /></span>}
          <div>
            <strong>{title}</strong>
            <span>{artist}</span>
          </div>
          {actions}
          <button type="button" className={styles.tool} aria-label="Cerrar letra" onClick={() => setFull(false)}>
            <ChevronDown size={20} />
          </button>
        </header>
        {body}
        <footer className={styles.fullFoot}>
          <WaveProgress
            value={scrub ?? currentTime}
            duration={duration}
            playing={playing}
            analyser={analyser}
            onScrub={setScrub}
            onSeek={onSeek}
          />
          <div className={styles.fullBtns}>
            <button type="button" aria-label="Anterior" onClick={onPrevious}>
              <SkipBack size={24} fill="currentColor" />
            </button>
            <button type="button" className={styles.fullPlay} aria-label={playing ? "Pausa" : "Reproducir"} onClick={onToggle}>
              {playing ? <Pause size={26} fill="currentColor" /> : <Play size={26} fill="currentColor" />}
            </button>
            <button type="button" aria-label="Siguiente" onClick={onNext}>
              <SkipForward size={24} fill="currentColor" />
            </button>
          </div>
        </footer>
        {fileInput}
      </div>,
      document.body,
    );
  }

  return (
    <div className={styles.card} style={cardVars(palette)}>
      {body}
      {lyrics && <div className={styles.footer}>{actions}</div>}
      {fileInput}
    </div>
  );
};
