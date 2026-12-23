import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlignLeft,
  AudioWaveform,
  BarChart3,
  Blend,
  FolderOpen,
  Heart,
  Info,
  ListMusic,
  Search,
  Menu,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Square,
  Timer,
} from "lucide-react";
import { Button } from "../components/Button";
import { Badge } from "../components/Badge";
import { WaveProgress } from "../components/WaveProgress";
import { VolumeButton } from "../components/VolumeButton";
import { Popover, PopoverContent, PopoverTrigger } from "../components/Popover";
import { Visualizer, type VisualizerMode } from "../components/Visualizer";
import { VisualizerPanel, VIZ_MODES } from "../components/VisualizerPanel";
import { LyricsPanel } from "../components/LyricsPanel";
import { SignalPath } from "../components/SignalPath";
import { QueueSheet } from "../components/QueueSheet";
import { InfoPanel } from "../components/InfoPanel";
import { StatsPanel } from "../components/StatsPanel";
import { LibraryDrawer } from "../components/LibraryDrawer";
import { SongMenuButton, SongMenuProvider, type GoTo } from "../components/SongMenu";
import { StarRating } from "../components/StarRating";
import { AmbientStage, ambientVars, type AmbientTab } from "../components/AmbientStage";
import { VinylStage } from "../components/VinylStage";
import { AboutSheet } from "../components/AboutSheet";
import { CoverHdSheet } from "../components/CoverHd";
import { TagSheets } from "../components/TagSheets";
import { BackupSheet } from "../components/BackupSheet";
import { CoverBackdrop } from "../components/CoverBackdrop";
import { BrumaBackdrop } from "../components/BrumaBackdrop";
import { HiResBadge } from "../components/HiResBadge";
import { DolbyBadge } from "../components/DolbyBadge";
import { ThemePicker, THEMES, LIGHT_THEMES, type ThemeId } from "../components/ThemePicker";
import { DesignPicker } from "../components/DesignPicker";
import { PlayerArt, type PlayerDesign } from "../components/PlayerArt";
import { EqSheet } from "../components/EqSheet";
import { WelcomeScreen } from "../components/WelcomeScreen";
import { MonthlySummary } from "../components/MonthlySummary";
import { useProfile } from "../helpers/profile";
import { summaryToAnnounce } from "../helpers/listenHistory";
import { usePlayer, CROSSFADE_OPTIONS, type Track } from "../helpers/usePlayer";
import { useCoverSwipe } from "../helpers/useCoverSwipe";
import { collectDroppedFiles } from "../helpers/collectDroppedFiles";
import { getCoverColors, getCoverPalette, type CoverPalette } from "../helpers/coverColors";
import type { InfoKind } from "../helpers/trackInfo";
import { addPhoneFolder, hasPhoneFolders, syncPhoneFolders } from "../app/phoneFolders";
import styles from "./_index.module.css";

// El mapa pesa: se carga solo al abrir la radio.
const RadioScreen = lazy(() => import("../components/RadioScreen"));

type SideTab = "lyrics" | "viz" | "stats" | "output" | "info";

const SIDE_TABS: { id: SideTab; label: string; icon: React.ReactNode }[] = [
  { id: "lyrics", label: "Letra", icon: <AlignLeft size={15} /> },
  { id: "viz", label: "Visual", icon: <AudioWaveform size={15} /> },
  { id: "stats", label: "Estadísticas", icon: <BarChart3 size={15} /> },
  { id: "output", label: "Salida", icon: <Activity size={15} /> },
  { id: "info", label: "Info", icon: <Info size={15} /> },
];

const DESIGN_IDS: PlayerDesign[] = ["classic", "ambient", "vinyl", "cassette", "minimal"];

const RATES = [0.75, 1, 1.25, 1.5, 2];


const SLEEP_OPTIONS: { label: string; value: number | "track" }[] = [
  { label: "15 minutos", value: 15 },
  { label: "30 minutos", value: 30 },
  { label: "45 minutos", value: 45 },
  { label: "1 hora", value: 60 },
  { label: "Al terminar la canción", value: "track" },
];

const fmtTime = (s: number) => {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
};

function specLabel(t: Track): string {
  const { meta } = t;
  const parts: string[] = [];
  if (meta.sampleRate) {
    parts.push(`${(meta.sampleRate / 1000).toFixed(meta.sampleRate % 1000 ? 1 : 0)} kHz`);
  }
  if (meta.bitDepth) parts.push(`${meta.bitDepth}-bit`);
  if (!meta.lossless && meta.bitrate) {
    parts.push(`${Math.round(meta.bitrate / 1000)} kbps`);
  }
  return parts.join(" · ");
}

const isHiRes = (t: Track) =>
  t.meta.lossless &&
  ((t.meta.sampleRate ?? 0) > 48000 || (t.meta.bitDepth ?? 0) > 16);

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not persisted; fine.
  }
}

export default function HomePage() {
  const player = usePlayer();
  const {
    tracks,
    queue,
    current,
    isPlaying,
    currentTime,
    duration,
    volume,
    muted,
    shuffle,
    repeat,
    rate,
    eq,
    tone,
    eqBands,
    loading,
    ready,
    analyser,
    sleepActive,
    sleepLeft,
    sleepAtTrackEnd,
  } = player;

  const [mode, setMode] = useState<VisualizerMode>(() => {
    const saved = readStored("reproductor-viz") as VisualizerMode | null;
    return VIZ_MODES.some((m) => m.id === saved) ? (saved as VisualizerMode) : "bars";
  });
  const [sideTab, setSideTab] = useState<SideTab>("lyrics");
  // La lista que suena va en una hoja aparte (icono junto a los controles y lupa arriba).
  const [queueOpen, setQueueOpen] = useState(false);
  const [jump, setJump] = useState<(GoTo & { n: number }) | null>(null);
  const goTo = (to: GoTo) => {
    setQueueOpen(false);
    setJump((j) => ({ ...to, n: (j?.n ?? 0) + 1 }));
    setDrawerOpen(true);
  };
  const [searchSignal, setSearchSignal] = useState(0);
  const openSearch = () => {
    setQueueOpen(true);
    setSearchSignal((n) => n + 1);
  };
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [radioOpen, setRadioOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const closeRadio = useCallback(() => setRadioOpen(false), []);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [eqOpen, setEqOpen] = useState(false);
  const profile = useProfile();
  const [editName, setEditName] = useState(false);
  const closeEditName = useCallback(() => setEditName(false), []);
  const [summary, setSummary] = useState<{ open: boolean; month: string | null }>({ open: false, month: null });
  const hasProfile = !!profile;
  // Al empezar un mes nuevo, el resumen del mes pasado se abre solo (una vez).
  useEffect(() => {
    if (!hasProfile) return;
    const t = window.setTimeout(() => {
      const m = summaryToAnnounce();
      if (m) setSummary({ open: true, month: m });
    }, 1800);
    return () => window.clearTimeout(t);
  }, [hasProfile]);
  const [infoKind, setInfoKind] = useState<InfoKind>("song");
  const [theme, setTheme] = useState<ThemeId>(() => {
    const saved = readStored("reproductor-theme");
    return THEMES.some((t) => t.id === saved) ? (saved as ThemeId) : "system";
  });
  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const [design, setDesign] = useState<PlayerDesign>(() => {
    const saved = readStored("reproductor-design");
    return DESIGN_IDS.includes(saved as PlayerDesign) ? (saved as PlayerDesign) : "classic";
  });
  const resolvedTheme: Exclude<ThemeId, "system"> =
    theme === "system" ? (systemDark ? "neon" : "light") : theme;
  const [colors, setColors] = useState<[string, string] | null>(null);
  const [palette, setPalette] = useState<CoverPalette | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [targetLang, setTargetLang] = useState(readStored("reproductor-lang") ?? "es");
  const [email, setEmail] = useState(readStored("reproductor-email") ?? "");
  const [showTranslation, setShowTranslation] = useState(true);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const sideRef = useRef<HTMLElement>(null);
  const dragDepth = useRef(0);

  useEffect(() => {
    folderInput.current?.setAttribute("webkitdirectory", "");
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => setSystemDark(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme;
    document.documentElement.style.colorScheme = LIGHT_THEMES.includes(resolvedTheme)
      ? "light"
      : "dark";
    writeStored("reproductor-theme", theme);
  }, [resolvedTheme, theme]);

  // The "Carátula" theme takes its colors from the song playing.
  useEffect(() => {
    const root = document.documentElement.style;
    if (palette) {
      root.setProperty("--cover-1", palette.accent);
      root.setProperty("--cover-2", palette.accent2);
      root.setProperty("--cover-bg", palette.deep);
    } else {
      root.removeProperty("--cover-1");
      root.removeProperty("--cover-2");
      root.removeProperty("--cover-bg");
    }
  }, [palette]);

  useEffect(() => {
    writeStored("reproductor-design", design);
  }, [design]);

  // Diseño Carátula: la barra de estado se funde con el fondo de la portada.
  const ambientMode = (design === "ambient" || design === "vinyl") && !(ready && tracks.length === 0 && loading === 0);
  useEffect(() => {
    if (ambientMode) document.documentElement.dataset.ambient = "";
    else delete document.documentElement.dataset.ambient;
  }, [ambientMode]);

  useEffect(() => {
    writeStored("reproductor-viz", mode);
  }, [mode]);

  useEffect(() => {
    writeStored("reproductor-lang", targetLang);
  }, [targetLang]);

  useEffect(() => {
    writeStored("reproductor-email", email);
  }, [email]);

  // Colors that follow the cover art.
  const coverUrl = current?.coverUrl;
  useEffect(() => {
    if (!coverUrl) {
      setColors(null);
      setPalette(null);
      return;
    }
    let cancelled = false;
    void getCoverColors(coverUrl).then((c) => {
      if (!cancelled) setColors(c);
    });
    void getCoverPalette(coverUrl).then((p) => {
      if (!cancelled) setPalette(p);
    });
    return () => {
      cancelled = true;
    };
  }, [coverUrl]);

  // Carpetas del teléfono guardadas: se revisan una vez al abrir la app.
  const playerRef = useRef(player);
  playerRef.current = player;
  const folderSynced = useRef(false);
  useEffect(() => {
    if (!ready || folderSynced.current) return;
    folderSynced.current = true;
    void syncPhoneFolders(() => playerRef.current);
  }, [ready]);
  const pickFolder = () => {
    if (hasPhoneFolders()) void addPhoneFolder(() => playerRef.current);
    else folderInput.current?.click();
  };

  // Drop files anywhere on the page.
  const { addFiles } = player;
  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current += 1;
      setDragOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragOver(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragOver(false);
      void collectDroppedFiles(e.dataTransfer).then(addFiles);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, [addFiles]);

  // Keyboard shortcuts.
  const { togglePlay, seek, next, previous, setVolume, setMuted } = player;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [role='slider']")) return;
      if (e.code === "Space") {
        if (target?.closest("button")) return;
        e.preventDefault();
        togglePlay();
      } else if (e.code === "ArrowRight") {
        e.preventDefault();
        if (e.shiftKey) next();
        else seek(Math.min(duration, currentTime + 5));
      } else if (e.code === "ArrowLeft") {
        e.preventDefault();
        if (e.shiftKey) previous();
        else seek(Math.max(0, currentTime - 5));
      } else if (e.code === "ArrowUp") {
        e.preventDefault();
        setVolume(Math.min(1, volume + 0.05));
      } else if (e.code === "ArrowDown") {
        e.preventDefault();
        setVolume(Math.max(0, volume - 0.05));
      } else if (e.code === "KeyM") {
        setMuted(!muted);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, seek, next, previous, setVolume, setMuted, duration, currentTime, volume, muted]);

  const onPick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    void addFiles(files);
  };

  const openInfo = (kind: InfoKind) => {
    setInfoKind(kind);
    setSideTab("info");
    if (window.matchMedia("(max-width: 980px)").matches) {
      sideRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const openTab = (tab: AmbientTab) => {
    if (tab === "queue") {
      setQueueOpen(true);
      return;
    }
    setSideTab(tab);
    if (window.matchMedia("(max-width: 980px)").matches) {
      sideRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleTranslate = async () => {
    if (!current) return;
    const ok = await player.translateLyrics(current.id, targetLang, email.trim() || undefined);
    if (ok) setShowTranslation(true);
  };

  const shownTime = scrub ?? currentTime;
  const empty = ready && tracks.length === 0 && loading === 0;
  const stageStyle = colors ? ({ "--glow": colors[0] } as React.CSSProperties) : undefined;
  const hasAlbum = !!current?.meta.album;
  const hasArtist =
    !!current && !!current.meta.artist && current.meta.artist !== "Artista desconocido";
  // Ambiente y Vinilo ocupan toda la pantalla con su propio escenario.
  const ambient = design === "ambient" || design === "vinyl";
  const isFav = !!current && player.favorites.includes(current.id);
  const crossfade = player.crossfade;
  // Tema «Bruma»: fondo claro difuminado (en Ambiente y Vinilo manda su propio fondo).
  const bruma = resolvedTheme === "bruma" && !(ambient && !empty);
  // Deslizar la portada: a la izquierda la siguiente canción, a la derecha la anterior.
  const coverSwipe = useCoverSwipe({ onNext: next, onPrev: previous, enabled: !!current && queue.length > 1 });

  return (
    <SongMenuProvider player={player} onGoTo={goTo}>
    <div
      className={`${styles.app} ${ambient && !empty ? styles.appAmbient : ""} ${
        bruma ? styles.appBruma : ""
      }`}
    >
      {bruma && <BrumaBackdrop coverUrl={current?.coverUrl} palette={palette} />}
      {design === "vinyl" && !empty && <div className={styles.vinylBackdrop} style={ambientVars(palette)} aria-hidden="true" />}
      {design === "ambient" && !empty && (
        <CoverBackdrop coverUrl={current?.coverUrl} playing={isPlaying} style={ambientVars(palette)} />
      )}
      <title>JJMusik · FLAC, MP3, WAV y más</title>
      <meta
        name="description"
        content="Reproduce tu música en todos los formatos, incluido FLAC, con letras sincronizadas, visualizadores y ecualizador."
      />
      <link rel="manifest" href="./manifest.json" />
      <meta name="theme-color" content="#0b0814" />

      <input
        ref={fileInput}
        type="file"
        multiple
        accept="audio/*,.flac,.ape,.wv,.mka,.opus,.m4a,.aac,.aif,.aiff,.aifc,.alac,.wma,.ogg,.oga,.ac3,.eac3,.ec3,.lrc"
        className={styles.hidden}
        onChange={onPick}
      />
      <input
        ref={folderInput}
        type="file"
        multiple
        className={styles.hidden}
        onChange={onPick}
      />

      {dragOver && (
        <div className={styles.dropOverlay}>
          <Music size={48} />
          <p>Suelta tus canciones o carpetas aquí</p>
        </div>
      )}

      <header className={styles.header}>
        <div className={styles.brand}>
          <Button
            variant="ghost"
            size="icon-md"
            className={styles.menuBtn}
            aria-label="Abrir biblioteca"
            onClick={() => setDrawerOpen(true)}
          >
            <Menu size={20} />
          </Button>
          <h1 className={styles.wordmark}>
            <button
              type="button"
              className={styles.wordmarkBtn}
              aria-label="JJMusik: versión e información de la app"
              onClick={() => setAboutOpen(true)}
            >
              <span className={styles.jj} aria-hidden="true">JJ</span>
              <span className={styles.musik} aria-hidden="true">Musik</span>
            </button>
          </h1>
        </div>
        <div className={styles.headerActions}>
          {!empty && (
            <Button variant="ghost" size="icon-md" aria-label="Buscar canciones" onClick={openSearch}>
              <Search size={18} />
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-md"
            className={player.radioState === "playing" ? styles.radioOn : undefined}
            aria-label="Abrir radio"
            onClick={() => setRadioOpen(true)}
          >
            <Radio size={19} />
          </Button>
          <ThemePicker theme={theme} onTheme={setTheme} />
          <DesignPicker design={design} onDesign={setDesign} />
        </div>
      </header>

      {empty ? (
        <main className={styles.empty}>
          <div className={styles.emptyVisual}>
            <Visualizer analyser={null} playing={false} mode="wave" themeKey={resolvedTheme} />
          </div>
          <h2>Tu música, en su máxima calidad</h2>
          <p>
            Arrastra tus canciones aquí o elígelas de tu dispositivo. Todo se reproduce
            en tu navegador: nada se sube a ningún servidor.
          </p>
          <div className={styles.formats}>
            {["FLAC", "MP3", "WAV", "OGG", "Opus", "AAC / M4A", "AIFF", "ALAC*"].map((f) => (
              <Badge key={f} variant="outline">{f}</Badge>
            ))}
          </div>
          <div className={styles.emptyActions}>
            <Button size="lg" onClick={() => fileInput.current?.click()}>
              <Plus size={18} /> Elegir archivos
            </Button>
            <Button size="lg" variant="outline" onClick={pickFolder}>
              <FolderOpen size={18} /> Elegir carpeta
            </Button>
          </div>
          <small className={styles.note}>
            Si incluyes archivos .lrc con el mismo nombre que la canción, verás la letra
            sincronizada. *Algunos formatos (ALAC, WMA, APE, WavPack) dependen del
            navegador; si no es compatible te avisaremos y pasaremos a la siguiente.
          </small>
        </main>
      ) : (
        <main className={styles.shell}>
          <section
            className={`${styles.stage} ${design === "minimal" ? styles.stageMinimal : ""} ${
              ambient ? styles.stageAmbient : ""
            }`}
            style={ambient ? { ...stageStyle, ...ambientVars(palette) } : stageStyle}
          >
            {design === "vinyl" ? (
              <VinylStage player={player} palette={palette} onInfo={openInfo} onTab={openTab} />
            ) : ambient ? (
              <AmbientStage
                player={player}
                palette={palette}
                onInfo={openInfo}
                onTab={openTab}
              />
            ) : (
            <>
            <div
              className={`${styles.backdrop} ${current?.coverUrl ? "" : styles.backdropNone}`}
              style={current?.coverUrl ? { backgroundImage: `url(${current.coverUrl})` } : undefined}
              aria-hidden="true"
            />

            <div className={design === "minimal" ? styles.minimalHead : styles.artHead}>
              <div
                ref={(n) => {
                  coverSwipe.zoneRef.current = n;
                }}
                className={`${styles.swipe} ${design === "minimal" ? styles.swipeMini : ""}`}
                {...coverSwipe.bind}
              >
                <PlayerArt
                  design={design}
                  track={current}
                  isPlaying={isPlaying}
                  progress={duration ? currentTime / duration : 0}
                  currentTime={currentTime}
                  duration={duration}
                  onSeek={seek}
                />
              </div>

            <div className={styles.meta}>
              {current ? (
                <>
                  <button
                    type="button"
                    className={styles.title}
                    title="Ver información de la canción"
                    onClick={() => openInfo("song")}
                  >
                    {current.meta.title}
                  </button>
                  <p className={styles.sub}>
                    {hasArtist ? (
                      <button
                        type="button"
                        className={styles.link}
                        title="Ver información del artista"
                        onClick={() => openInfo("artist")}
                      >
                        {current.meta.artist}
                      </button>
                    ) : (
                      <span>{current.meta.artist}</span>
                    )}
                    {hasAlbum && (
                      <>
                        <span className={styles.sep}>—</span>
                        <button
                          type="button"
                          className={styles.link}
                          title="Ver información del álbum"
                          onClick={() => openInfo("album")}
                        >
                          {current.meta.album}
                        </button>
                      </>
                    )}
                  </p>
                  <div className={styles.badges}>
                    <Badge variant={current.meta.lossless ? "primary" : "secondary"}>
                      {current.meta.codec}
                    </Badge>
                    {isHiRes(current) && <HiResBadge detail={specLabel(current)} />}
                    {current.meta.dolby && <DolbyBadge name={current.meta.dolby} />}
                    <span className={styles.spec}>{specLabel(current)}</span>
                  </div>
                  <StarRating
                    className={styles.stars}
                    value={player.ratings[current.id] ?? 0}
                    onChange={(n) => player.setRating(current.id, n)}
                  />
                </>
              ) : (
                <>
                  <h2 className={styles.titlePlain}>Nada en reproducción</h2>
                  <p className={styles.sub}>Elige una canción de la lista</p>
                </>
              )}
            </div>
            </div>

            <div className={styles.progress}>
              <WaveProgress
                value={shownTime}
                duration={duration}
                playing={isPlaying}
                disabled={!current}
                analyser={player.analyser}
                onScrub={setScrub}
                onSeek={seek}
              />
              <div className={styles.times}>
                <span>{fmtTime(shownTime)}</span>
                <span>{fmtTime(duration)}</span>
              </div>
            </div>

            <div className={styles.controls}>
              <Button
                variant={shuffle ? "secondary" : "ghost"}
                size="icon-md"
                shape="pill"
                aria-label="Aleatorio"
                aria-pressed={shuffle}
                className={shuffle ? styles.active : ""}
                onClick={() => player.setShuffle(!shuffle)}
              >
                <Shuffle size={18} />
              </Button>
              <Button variant="ghost" size="icon-lg" shape="pill" aria-label="Anterior" onClick={previous}>
                <SkipBack size={22} />
              </Button>
              <button
                type="button"
                className={styles.playBtn}
                aria-label={isPlaying ? "Pausa" : "Reproducir"}
                onClick={togglePlay}
                disabled={queue.length === 0}
              >
                {isPlaying ? <Pause size={28} /> : <Play size={28} />}
              </button>
              <Button variant="ghost" size="icon-lg" shape="pill" aria-label="Siguiente" onClick={next}>
                <SkipForward size={22} />
              </Button>
              <Button
                variant={repeat !== "off" ? "secondary" : "ghost"}
                size="icon-md"
                shape="pill"
                aria-label={`Repetir: ${repeat}`}
                className={repeat !== "off" ? styles.active : ""}
                onClick={player.cycleRepeat}
              >
                {repeat === "one" ? <Repeat1 size={18} /> : <Repeat size={18} />}
              </Button>
            </div>
            </>
            )}

            <div className={`${styles.extras} ${ambient ? styles.extrasAmbient : ""}`}>
              <div className={styles.extraBtns}>
                {!ambient && (
                  <VolumeButton volume={volume} muted={muted} onVolume={setVolume} onMuted={setMuted} />
                )}
                {!ambient && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    shape="pill"
                    aria-label="Lista en reproducción"
                    onClick={() => setQueueOpen(true)}
                  >
                    <ListMusic size={16} />
                  </Button>
                )}
                {!ambient && current && (
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    shape="pill"
                    aria-label={isFav ? "Quitar de favoritas" : "Añadir a favoritas"}
                    aria-pressed={isFav}
                    className={isFav ? styles.fav : ""}
                    onClick={() => player.toggleFavorite(current.id)}
                  >
                    <Heart size={16} fill={isFav ? "currentColor" : "none"} />
                  </Button>
                )}
                {!ambient && current && <SongMenuButton track={current} size={16} />}
                <Button
                  variant="ghost"
                  size="sm"
                  className={styles.mono}
                  onClick={() =>
                    player.setRate(RATES[(RATES.indexOf(rate) + 1) % RATES.length])
                  }
                  aria-label="Velocidad"
                >
                  {rate}×
                </Button>

                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Temporizador para dormir"
                      className={sleepActive ? styles.active : ""}
                    >
                      <Timer size={16} />
                      {sleepActive && (
                        <span className={styles.mono}>
                          {sleepAtTrackEnd ? "fin" : fmtTime(sleepLeft)}
                        </span>
                      )}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className={styles.pop}>
                    <strong>Apagar la música en…</strong>
                    {SLEEP_OPTIONS.map((o) => (
                      <button
                        key={o.label}
                        type="button"
                        className={styles.popItem}
                        onClick={() => player.setSleep(o.value)}
                      >
                        {o.label}
                      </button>
                    ))}
                    {sleepActive && (
                      <Button variant="outline" size="sm" onClick={() => player.setSleep(null)}>
                        Cancelar temporizador
                      </Button>
                    )}
                    <small className={styles.muted}>
                      El volumen baja poco a poco los últimos segundos.
                    </small>
                  </PopoverContent>
                </Popover>

                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Transición entre canciones"
                      className={crossfade > 0 ? styles.active : ""}
                    >
                      <Blend size={16} />
                      {crossfade > 0 && <span className={styles.mono}>{crossfade}s</span>}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className={styles.pop}>
                    <strong>Transición entre canciones</strong>
                    <small className={styles.muted}>
                      El final de una canción se funde con el inicio de la siguiente.
                    </small>
                    <div className={styles.presets}>
                      {CROSSFADE_OPTIONS.map((s) => (
                        <button
                          key={s}
                          type="button"
                          className={`${styles.chip} ${crossfade === s ? styles.chipOn : ""}`}
                          onClick={() => player.setCrossfade(s)}
                        >
                          {s === 0 ? "Apagada" : `${s} s`}
                        </button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>

                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Ecualizador"
                  className={eq.some((g) => g !== 0) || tone.bass || tone.mid || tone.treble ? styles.active : ""}
                  onClick={() => setEqOpen(true)}
                >
                  <SlidersHorizontal size={16} /> EQ
                </Button>
              </div>
            </div>
          </section>

          <aside className={`${styles.side} ${sideTab === "lyrics" ? styles.sideLyrics : ""}`} ref={sideRef}>
            <div className={styles.sideTabs} role="tablist">
              {SIDE_TABS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={sideTab === t.id}
                  aria-label={t.label}
                  title={t.label}
                  className={`${styles.sideTab} ${sideTab === t.id ? styles.sideTabOn : ""}`}
                  onClick={() => setSideTab(t.id)}
                >
                  {t.icon} <span className={styles.sideLabel}>{t.label}</span>
                  {t.id === "lyrics" && current?.meta.lyrics?.lines && (
                    <span className={styles.dot} aria-label="Sincronizada" />
                  )}
                </button>
              ))}
            </div>
            <div className={styles.sideBody}>
              {sideTab === "lyrics" && (
                <LyricsPanel
                  palette={palette}
                  title={current?.meta.title}
                  artist={current?.meta.artist}
                  coverUrl={current?.coverUrl}
                  duration={duration}
                  playing={isPlaying}
                  analyser={player.analyser}
                  onToggle={togglePlay}
                  onNext={next}
                  onPrevious={previous}
                  lyrics={current?.meta.lyrics}
                  hasTrack={!!current}
                  currentTime={currentTime}
                  searching={player.lyricsSearching}
                  onSeek={seek}
                  onSearch={() => current && void player.searchLyrics(current.id)}
                  onPickFile={(f) => current && void player.loadLrcFile(current.id, f)}
                  targetLang={targetLang}
                  onTargetLang={setTargetLang}
                  email={email}
                  onEmail={setEmail}
                  translating={player.translating}
                  onTranslate={() => void handleTranslate()}
                  showTranslation={showTranslation}
                  onShowTranslation={setShowTranslation}
                />
              )}
              {sideTab === "viz" && (
                <VisualizerPanel
                  analyser={analyser}
                  playing={isPlaying}
                  mode={mode}
                  onMode={setMode}
                  colors={colors}
                  coverUrl={current?.coverUrl}
                  themeKey={resolvedTheme}
                  pauseMusic={() => {
                    if (!player.isPlaying) return false;
                    player.togglePlay();
                    return true;
                  }}
                  resumeMusic={() => {
                    if (!player.isPlaying) player.togglePlay();
                  }}
                />
              )}
              {sideTab === "stats" && <StatsPanel player={player} />}
              {sideTab === "output" && (
                <SignalPath
                  track={current}
                  ctx={player.audioCtx}
                  isPlaying={isPlaying}
                  eq={eq}
                  rate={rate}
                  volume={volume}
                  muted={muted}
                />
              )}
              {sideTab === "info" && (
                <InfoPanel track={current} kind={infoKind} onKind={setInfoKind} />
              )}
            </div>
          </aside>
        </main>
      )}

      {!empty && (
        <QueueSheet player={player} open={queueOpen} onOpenChange={setQueueOpen} searchSignal={searchSignal} />
      )}

      <AboutSheet open={aboutOpen} onOpenChange={setAboutOpen} />
      <CoverHdSheet player={player} />
      <TagSheets player={player} />
      <BackupSheet player={player} open={backupOpen} onOpenChange={setBackupOpen} />
      <EqSheet open={eqOpen} onOpenChange={setEqOpen} player={player} />
      <MonthlySummary
        open={summary.open}
        month={summary.month}
        onOpenChange={(o) => setSummary((s) => ({ ...s, open: o }))}
        player={player}
      />
      <WelcomeScreen editing={editName} onDone={closeEditName} />
      <LibraryDrawer
        player={player}
        open={drawerOpen}
        onOpenChange={setDrawerOpen}
        onShowQueue={() => {
          setDrawerOpen(false);
          if (!empty) openTab("queue");
        }}
        jump={jump}
        onAddFolder={() => {
          setDrawerOpen(false);
          pickFolder();
        }}
        onAddFiles={() => {
          setDrawerOpen(false);
          fileInput.current?.click();
        }}
        onOpenSummary={() => {
          setDrawerOpen(false);
          setSummary({ open: true, month: null });
        }}
        onOpenBackup={() => {
          setDrawerOpen(false);
          setBackupOpen(true);
        }}
        onOpenRadio={() => {
          setDrawerOpen(false);
          setRadioOpen(true);
        }}
        onEditName={() => {
          setDrawerOpen(false);
          setEditName(true);
        }}
      />

      {radioOpen && (
        <Suspense fallback={null}>
          <RadioScreen player={player} onClose={closeRadio} />
        </Suspense>
      )}

      {player.station && !radioOpen && (
        <div className={styles.radioBar} role="region" aria-label="Radio">
          <span className={styles.radioIcon}>
            <Radio size={16} />
          </span>
          <button type="button" className={styles.radioName} onClick={() => setRadioOpen(true)}>
            <small>
              {player.radioState === "loading"
                ? "Conectando…"
                : player.radioState === "playing"
                  ? "Radio en vivo"
                  : "Radio en pausa"}
            </small>
            <strong>{player.station.name}</strong>
          </button>
          <Button size="icon-sm" onClick={player.toggleRadio} aria-label={player.radioState === "playing" ? "Pausar radio" : "Reanudar radio"}>
            {player.radioState === "playing" ? <Pause size={14} /> : <Play size={14} />}
          </Button>
          <Button size="icon-sm" variant="ghost" onClick={player.stopRadio} aria-label="Detener radio">
            <Square size={14} />
          </Button>
        </div>
      )}
    </div>
    </SongMenuProvider>
  );
}
