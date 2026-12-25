import { useEffect, useRef, useState } from "react";
import { Blend, Gauge, Heart, ListMusic, SlidersHorizontal, Timer } from "lucide-react";
import { SongMenuButton, useSongMenu } from "./SongMenu";
import { VolumeButton } from "./VolumeButton";
import { sleepLabel } from "../helpers/playOptions";
import type { Player } from "../helpers/usePlayer";
import styles from "./ControlDock.module.css";

/** Avisos de lo que está activo (velocidad, temporizador, transición). Tocar abre su ajuste. */
export const ActiveChips = ({ player, className = "" }: { player: Player; className?: string }) => {
  const open = useSongMenu();
  const { current, rate, sleepActive, sleepLeft, sleepAtTrackEnd, crossfade } = player;
  if (!current || (rate === 1 && !sleepActive && !crossfade)) return null;
  const chip = (view: "rate" | "sleep" | "fade", icon: React.ReactNode, text: string, label: string) => (
    <button type="button" aria-label={`${label}: ${text}`} onClick={() => open(current, { player: true, view })}>
      {icon} {text}
    </button>
  );
  return (
    <div className={`${styles.chips} ${className}`}>
      {sleepActive && chip("sleep", <Timer size={13} />, sleepLabel(sleepLeft, sleepAtTrackEnd), "Temporizador")}
      {rate !== 1 && chip("rate", <Gauge size={13} />, `${rate}×`, "Velocidad")}
      {crossfade > 0 && chip("fade", <Blend size={13} />, `${crossfade} s`, "Transición")}
    </div>
  );
};

interface Props {
  player: Player;
  onQueue: () => void;
  onEq: () => void;
}

/** Cápsula bajo el play: volumen, lista, favorita, ecualizador y más. */
export const ControlDock = ({ player, onQueue, onEq }: Props) => {
  const { current, eq, tone } = player;
  const fav = !!current && player.favorites.includes(current.id);
  const eqOn = player.fx.pitch !== 0 || player.fx.space !== "off" || eq.some((g) => g !== 0) || !!tone.bass || !!tone.mid || !!tone.treble;
  // El corazón solo salta al marcarla, no al pasar a una canción que ya era favorita.
  const [pop, setPop] = useState(0);
  const lastId = useRef(current?.id);
  useEffect(() => {
    lastId.current = current?.id;
    setPop(0);
  }, [current?.id]);
  return (
    <div className={styles.wrap}>
      <div className={styles.dock} role="group" aria-label="Controles de la canción">
        <VolumeButton size={21} volume={player.volume} muted={player.muted} onVolume={player.setVolume} onMuted={player.setMuted} />
        <button type="button" aria-label="Lista en reproducción" onClick={onQueue}>
          <ListMusic size={21} />
        </button>
        <button
          type="button"
          className={fav ? styles.fav : ""}
          disabled={!current}
          aria-label={fav ? "Quitar de favoritas" : "Añadir a favoritas"}
          aria-pressed={fav}
          onClick={() => {
            if (!current) return;
            if (!fav) setPop((n) => n + 1);
            player.toggleFavorite(current.id);
          }}
        >
          <span key={pop} className={pop > 0 && fav ? styles.pop : styles.still}>
            <Heart size={21} fill={fav ? "currentColor" : "none"} />
          </span>
        </button>
        <button type="button" className={eqOn ? styles.on : ""} aria-label="Ecualizador" onClick={onEq}>
          <SlidersHorizontal size={20} />
          <b>EQ</b>
        </button>
        {current ? (
          <SongMenuButton track={current} size={22} extra={{ player: true }} className={styles.more} />
        ) : (
          <span className={styles.gap} />
        )}
      </div>
      <ActiveChips player={player} />
    </div>
  );
};
