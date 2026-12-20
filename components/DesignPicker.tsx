import { Check, Disc, Image, LayoutTemplate, Minimize2, Sunset, Voicemail } from "lucide-react";
import { Button } from "./Button";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import type { PlayerDesign } from "./PlayerArt";
import styles from "./ThemePicker.module.css";

const DESIGNS: { id: PlayerDesign; label: string; hint: string; icon: React.ReactNode }[] = [
  { id: "classic", label: "Clásico", hint: "Carátula grande", icon: <Image size={18} /> },
  {
    id: "ambient",
    label: "Ambiente",
    hint: "Pantalla completa con los colores de la carátula",
    icon: <Sunset size={18} />,
  },
  { id: "vinyl", label: "Vinilo", hint: "Tocadiscos con disco giratorio", icon: <Disc size={18} /> },
  { id: "cassette", label: "Casete", hint: "Cinta con carretes que giran", icon: <Voicemail size={18} /> },
  { id: "minimal", label: "Minimalista", hint: "Carátula pequeña, más espacio", icon: <Minimize2 size={18} /> },
];

interface Props {
  design: PlayerDesign;
  onDesign: (design: PlayerDesign) => void;
}

export const DesignPicker = ({ design, onDesign }: Props) => (
  <Popover>
    <PopoverTrigger asChild>
      <Button variant="ghost" size="icon-md" shape="pill" aria-label="Cambiar diseño del reproductor">
        <LayoutTemplate size={18} />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" className={styles.pop}>
      <strong>Diseño del reproductor</strong>
      {DESIGNS.map((d) => (
        <button
          key={d.id}
          type="button"
          className={`${styles.item} ${design === d.id ? styles.on : ""}`}
          onClick={() => onDesign(d.id)}
        >
          <span className={styles.iconBox}>{d.icon}</span>
          <span className={styles.text}>
            <span className={styles.name}>{d.label}</span>
            <span className={styles.hint}>{d.hint}</span>
          </span>
          {design === d.id && <Check size={16} />}
        </button>
      ))}
    </PopoverContent>
  </Popover>
);