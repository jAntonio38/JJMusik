import { useEffect, useRef, useState } from "react";
import { AudioWaveform, Bluetooth, ChevronDown, Headphones, Maximize2, Minimize2, Minus, Palette, Plus, Timer } from "lucide-react";
import { onBackButton } from "../app/nativeShell";
import { useNativeAudioInfo } from "../app/audioOut";
import { autoLatencyMs, getVizOffset, setVizOffset } from "../helpers/vizSync";
import { BAR_STYLE_KEY, BAR_STYLES, isBarMode, parseBarChoice, type BarMode, type BarStyleId } from "../helpers/barStyles";
import { BarStyleSheet } from "./BarStyleSheet";
import { useKeepScreenOn } from "../helpers/useKeepScreenOn";
import { VizCalibrate } from "./VizCalibrate";
import { Visualizer, type VisualizerMode } from "./Visualizer";
import styles from "./VisualizerPanel.module.css";

export const VIZ_MODES: { id: VisualizerMode; label: string }[] = [
  { id: "bars", label: "Barras" },
  { id: "wave", label: "Onda" },
  { id: "circle", label: "Círculo" },
  { id: "particles", label: "Partículas" },
  { id: "mountains", label: "Montañas" },
  { id: "tunnel", label: "Túnel" },
  { id: "cover", label: "Carátula" },
  { id: "aurora", label: "Aurora" },
  { id: "stars", label: "Hiperespacio" },
  { id: "blob", label: "Líquido" },
  { id: "synthwave", label: "Retro 80s" },
  { id: "spectrogram", label: "Cascada" },
  { id: "helix", label: "ADN" },
];

interface Props {
  analyser: AnalyserNode | null;
  playing: boolean;
  mode: VisualizerMode;
  onMode: (mode: VisualizerMode) => void;
  colors: [string, string] | null;
  coverUrl?: string;
  themeKey: string;
  /** Pausa la música para calibrar; devuelve si estaba sonando. */
  pauseMusic: () => boolean;
  resumeMusic: () => void;
}

export const VisualizerPanel = ({
  analyser,
  playing,
  mode,
  onMode,
  colors,
  coverUrl,
  themeKey,
  pauseMusic,
  resumeMusic,
}: Props) => {
  const [calibrate, setCalibrate] = useState(false);
  const [choice, setChoice] = useState(() => {
    try {
      return parseBarChoice(localStorage.getItem(BAR_STYLE_KEY));
    } catch {
      return parseBarChoice(null);
    }
  });
  const [stylesOpen, setStylesOpen] = useState(false);
  const barMode: BarMode | null = isBarMode(mode) ? mode : null;
  const barStyle: BarStyleId = barMode ? choice[barMode] : "clasico";
  const barLabel = BAR_STYLES.find((s) => s.id === barStyle)?.label ?? "";
  const pickStyle = (id: BarStyleId) => {
    if (!barMode) return;
    const next = { ...choice, [barMode]: id };
    setChoice(next);
    try {
      localStorage.setItem(BAR_STYLE_KEY, JSON.stringify(next));
    } catch {
      // Sin espacio: el estilo dura hasta cerrar la app.
    }
  };
  const box = useRef<HTMLDivElement>(null);
  const [nat] = useNativeAudioInfo();
  const bluetooth =
    !!nat && (!!nat.routeIsBluetooth || nat.device?.type === "bluetooth" || nat.device?.type === "ble");
  const [, bump] = useState(0);
  const sync = getVizOffset(bluetooth);
  const nudge = (d: number) => {
    setVizOffset(bluetooth, d === 0 ? 0 : sync + d);
    bump((n) => n + 1);
  };
  const total = Math.round(autoLatencyMs(analyser?.context, bluetooth) + sync);
  const modeLabel = VIZ_MODES.find((m) => m.id === mode)?.label ?? "";
  const chipsRef = useRef<HTMLDivElement>(null);
  // El estilo elegido queda a la vista en la fila de estilos.
  useEffect(() => {
    const el = chipsRef.current?.querySelector<HTMLElement>("[aria-pressed=true]");
    el?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [mode]);

  // Pantalla completa del sistema si se puede; si no, la caja ocupa toda la pantalla con CSS.
  const [full, setFull] = useState<"none" | "native" | "css">("none");
  useEffect(() => {
    const onChange = () => {
      if (document.fullscreenElement === box.current) setFull("native");
      else setFull((f) => (f === "native" ? "none" : f));
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  useKeepScreenOn(box, playing, full !== "none");
  const exitFull = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    setFull("none");
  };
  // El botón Atrás del teléfono sale primero de la pantalla completa.
  useEffect(() => {
    if (full === "none") return;
    return onBackButton(exitFull);
  }, [full]);
  useEffect(() => {
    if (full !== "css") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFull("none");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);
  useEffect(() => () => {
    if (document.fullscreenElement && document.fullscreenElement === box.current) void document.exitFullscreen().catch(() => undefined);
  }, []);

  const toggleFullscreen = () => {
    const el = box.current;
    if (!el) return;
    if (full !== "none") return exitFull();
    if (el.requestFullscreen) {
      el.requestFullscreen().then(
        () => setFull("native"),
        () => setFull("css"),
      );
    } else {
      setFull("css");
    }
  };

  return (
    <div className={styles.panel}>
      <div className={`${styles.viz} ${full !== "none" ? styles.isFull : ""} ${full === "css" ? styles.cssFull : ""} ${full !== "none" && barStyle !== "clasico" ? styles.darkFull : ""}`} ref={box}>
        <Visualizer
          analyser={analyser}
          playing={playing}
          mode={mode}
          colors={colors}
          coverUrl={coverUrl}
          themeKey={themeKey}
          bluetooth={bluetooth}
          syncMs={sync}
          barStyle={barStyle}
        />
        {full === "none" && (
          <span className={styles.modePill}>
            <AudioWaveform size={13} /> {modeLabel}
          </span>
        )}
        {full === "none" ? (
          <button
            type="button"
            className={styles.full}
            aria-label="Pantalla completa"
            onClick={toggleFullscreen}
          >
            <Maximize2 size={15} />
          </button>
        ) : (
          <button type="button" className={styles.exitFull} aria-label="Salir de pantalla completa" onClick={exitFull}>
            <Minimize2 size={22} />
            <span>Salir</span>
          </button>
        )}
      </div>
      <div className={styles.chips} ref={chipsRef} role="group" aria-label="Estilo del visualizador">
        {VIZ_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            aria-pressed={mode === m.id}
            className={`${styles.chip} ${mode === m.id ? styles.chipOn : ""}`}
            onClick={() => onMode(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>

      {barMode && (
        <button type="button" className={styles.styleBtn} onClick={() => setStylesOpen(true)} aria-haspopup="dialog">
          <Palette size={17} />
          <span>Estilo</span>
          <b>{barLabel}</b>
          <ChevronDown size={17} />
        </button>
      )}

      <section className={styles.sync}>
        <div className={styles.syncHead}>
          <span className={styles.syncIcon}>{bluetooth ? <Bluetooth size={16} /> : <Timer size={16} />}</span>
          <div className={styles.syncText}>
            <strong>Sincronía{bluetooth ? " · Bluetooth" : ""}</strong>
            <span>
              {sync === 0 ? "Automática" : "Ajustada"} · retraso de {total}&nbsp;ms
            </span>
          </div>
          <div className={styles.syncCtl}>
            <button type="button" aria-label="Adelantar las figuras" onClick={() => nudge(-20)}>
              <Minus size={15} />
            </button>
            <button
              type="button"
              className={styles.syncVal}
              title="Volver al ajuste automático"
              aria-label="Volver al ajuste automático"
              onClick={() => nudge(0)}
            >
              {sync === 0 ? "Auto" : `${sync > 0 ? "+" : ""}${sync}`}
            </button>
            <button type="button" aria-label="Retrasar las figuras" onClick={() => nudge(20)}>
              <Plus size={15} />
            </button>
          </div>
        </div>
        <button type="button" className={styles.calibrate} onClick={() => setCalibrate(true)} disabled={!analyser}>
          <Headphones size={17} />
          <span>
            <b>Calibrar con un clic</b>
            <small>Mide cuánto tardan tus audífonos o bocina</small>
          </span>
        </button>
      </section>

      {barMode && (
        <BarStyleSheet open={stylesOpen} onOpenChange={setStylesOpen} mode={barMode} value={barStyle} onPick={pickStyle} colors={colors} />
      )}
      <VizCalibrate
        open={calibrate}
        onOpenChange={setCalibrate}
        ctx={analyser?.context ?? null}
        bluetooth={bluetooth}
        pauseMusic={pauseMusic}
        resumeMusic={resumeMusic}
        onSaved={() => bump((n) => n + 1)}
      />
    </div>
  );
};