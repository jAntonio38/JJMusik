import { useEffect, useRef, useState } from "react";
import { Volume1, Volume2, VolumeX } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import { Slider } from "./Slider";
import styles from "./VolumeButton.module.css";

interface Props {
  volume: number;
  muted: boolean;
  onVolume: (v: number) => void;
  onMuted: (m: boolean) => void;
  className?: string;
  size?: number;
}

const HIDE_AFTER = 3000;

/** El volumen, guardado en un botón: la barra sale al tocarlo y se esconde sola. */
export const VolumeButton = ({ volume, muted, onVolume, onMuted, className = "", size = 16 }: Props) => {
  const [open, setOpen] = useState(false);
  const timer = useRef(0);
  const shown = muted ? 0 : volume;
  const Icon = shown === 0 ? VolumeX : shown < 0.5 ? Volume1 : Volume2;

  const hold = () => window.clearTimeout(timer.current);
  const wait = () => {
    hold();
    timer.current = window.setTimeout(() => setOpen(false), HIDE_AFTER);
  };
  useEffect(() => {
    if (open) wait();
    return hold;
  }, [open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={`${styles.trigger} ${className}`}
          aria-label={shown === 0 ? "Volumen: sin sonido" : `Volumen: ${Math.round(shown * 100)} %`}
        >
          <Icon size={size} />
        </button>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="center"
        sideOffset={8}
        collisionPadding={12}
        className={styles.pop}
        onPointerDown={hold}
        onPointerUp={wait}
        onKeyDown={wait}
      >
        <button
          type="button"
          className={styles.mute}
          aria-label={muted ? "Activar sonido" : "Silenciar"}
          aria-pressed={muted}
          onClick={() => onMuted(!muted)}
        >
          <Icon size={18} />
        </button>
        <Slider
          className={styles.slider}
          value={[shown]}
          max={1}
          step={0.01}
          onValueChange={([v]) => {
            onMuted(false);
            onVolume(v);
          }}
          aria-label="Volumen"
        />
        <span className={styles.num}>{Math.round(shown * 100)}</span>
      </PopoverContent>
    </Popover>
  );
};
