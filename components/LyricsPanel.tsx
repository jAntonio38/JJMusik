import { useEffect, useRef } from "react";
import { Languages, Loader2, Search, Upload } from "lucide-react";
import { Button } from "./Button";
import { Input } from "./Input";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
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
}: Props) => {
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

  useEffect(() => {
    const box = boxRef.current;
    const el = activeRef.current;
    if (!box || !el || Date.now() < userScrollUntil.current) return;
    box.scrollTo({
      top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2,
      behavior: "smooth",
    });
  }, [active]);

  const pauseAutoScroll = () => {
    userScrollUntil.current = Date.now() + 3000;
  };

  const progress =
    translating && translating.total > 0
      ? Math.round((translating.done / translating.total) * 100)
      : 0;

  const actions = (
    <div className={styles.actions}>
      <Button size="sm" variant="outline" onClick={onSearch} disabled={searching || !hasTrack}>
        {searching ? <Loader2 size={14} className={styles.spin} /> : <Search size={14} />}
        {lyrics?.lines ? "Buscar otra" : "Buscar en línea"}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()} disabled={!hasTrack}>
        <Upload size={14} /> Cargar .lrc
      </Button>
      {lyrics && (
        <Popover>
          <PopoverTrigger asChild>
            <Button size="sm" variant={showTr ? "secondary" : "ghost"} aria-label="Traducir letra">
              {translating ? <Loader2 size={14} className={styles.spin} /> : <Languages size={14} />}
              {translating ? `${progress}%` : "Traducir"}
            </Button>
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
    </div>
  );

  if (!lyrics) {
    return (
      <div className={styles.empty}>
        <p>{hasTrack ? "Esta canción no tiene letra guardada." : "Elige una canción para ver su letra."}</p>
        {hasTrack && (
          <small>
            Al buscar en línea se envía el título y el artista a LRCLIB, una base
            de letras gratuita.
          </small>
        )}
        {actions}
      </div>
    );
  }

  const plainLines = lines ? null : (lyrics.plain ?? "").split("\n");

  return (
    <div className={styles.wrap}>
      <div
        ref={boxRef}
        className={styles.box}
        onWheel={pauseAutoScroll}
        onTouchMove={pauseAutoScroll}
      >
        {lines ? (
          <div className={styles.lines}>
            {lines.map((l, i) => (
              <button
                key={`${l.time}-${i}`}
                ref={i === active ? activeRef : undefined}
                type="button"
                className={`${styles.line} ${i === active ? styles.active : i < active ? styles.past : ""}`}
                onClick={() => onSeek(l.time)}
              >
                <span>{l.text || "♪"}</span>
                {showTr && translation[i] && <span className={styles.tr}>{translation[i]}</span>}
              </button>
            ))}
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
      <div className={styles.footer}>
        <span className={styles.source}>
          {SOURCES[lyrics.source]}
          {!lines && " · sin sincronizar"}
        </span>
        {actions}
      </div>
    </div>
  );
};
