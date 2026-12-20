import { useRef, useState } from "react";
import { Maximize2, Minus, Plus } from "lucide-react";
import { useNativeAudioInfo } from "../app/audioOut";
import { getVizOffset, setVizOffset } from "../helpers/vizSync";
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
}

export const VisualizerPanel = ({ analyser, playing, mode, onMode, colors, coverUrl, themeKey }: Props) => {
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

  const toggleFullscreen = () => {
    const el = box.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.();
  };

  return (
    <div className={styles.panel}>
      <div className={styles.viz} ref={box}>
        <Visualizer
          analyser={analyser}
          playing={playing}
          mode={mode}
          colors={colors}
          coverUrl={coverUrl}
          themeKey={themeKey}
          bluetooth={bluetooth}
          syncMs={sync}
        />
        <button
          type="button"
          className={styles.full}
          aria-label="Pantalla completa"
          onClick={toggleFullscreen}
        >
          <Maximize2 size={15} />
        </button>
      </div>
      <div className={styles.sync}>
        <div className={styles.syncText}>
          <strong>Sincronía con el sonido{bluetooth ? " · Bluetooth" : ""}</strong>
          <span>Si las figuras se adelantan al golpe, toca +. Si van tarde, toca −.</span>
        </div>
        <div className={styles.syncCtl}>
          <button type="button" aria-label="Adelantar las figuras" onClick={() => nudge(-25)}>
            <Minus size={15} />
          </button>
          <button
            type="button"
            className={styles.syncVal}
            title="Volver al ajuste automático"
            onClick={() => nudge(0)}
          >
            {sync === 0 ? "Auto" : `${sync > 0 ? "+" : ""}${sync} ms`}
          </button>
          <button type="button" aria-label="Retrasar las figuras" onClick={() => nudge(25)}>
            <Plus size={15} />
          </button>
        </div>
      </div>
      <div className={styles.chips}>
        {VIZ_MODES.map((m) => (
          <button
            key={m.id}
            type="button"
            className={`${styles.chip} ${mode === m.id ? styles.chipOn : ""}`}
            onClick={() => onMode(m.id)}
          >
            {m.label}
          </button>
        ))}
      </div>
    </div>
  );
};