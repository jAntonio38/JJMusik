import { Check, Palette } from "lucide-react";
import { Button } from "./Button";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import styles from "./ThemePicker.module.css";

export type ThemeId =
  | "system"
  | "cover"
  | "neon"
  | "ocean"
  | "sunset"
  | "aurora"
  | "vapor"
  | "forest"
  | "ruby"
  | "mono"
  | "light"
  | "peach"
  | "bruma";

/** Themes with a light background. */
export const LIGHT_THEMES: ThemeId[] = ["light", "peach", "bruma"];

export const THEMES: {
  id: ThemeId;
  label: string;
  hint: string;
  colors: [string, string, string];
  swatch?: string;
}[] = [
  {
    id: "system",
    label: "Sistema",
    hint: "Sigue el modo claro u oscuro de tu dispositivo",
    colors: ["#7c4dff", "#e0187f", "#8a7fa8"],
    swatch: "linear-gradient(90deg, #0b0814 50%, #f6f2ff 50%)",
  },
  {
    id: "cover",
    label: "Carátula",
    hint: "Cambia de color con cada canción",
    colors: ["#ff9a3c", "#3b82f6", "#0c0b0f"],
    swatch: "conic-gradient(#ff3d77, #ffb938, #3ddc97, #3b82f6, #a855f7, #ff3d77)",
  },
  { id: "neon", label: "Neón", hint: "Oscuro · magenta y violeta", colors: ["#ff3d9a", "#7c4dff", "#0b0814"] },
  { id: "ocean", label: "Océano", hint: "Oscuro · turquesa y azul", colors: ["#19d3c5", "#3b82f6", "#06121c"] },
  { id: "sunset", label: "Atardecer", hint: "Oscuro · naranja y rosa", colors: ["#ff9a3c", "#ff3d77", "#150b0f"] },
  { id: "aurora", label: "Aurora", hint: "Oscuro · verde boreal y violeta", colors: ["#3df5a7", "#8b5cf6", "#050d12"] },
  { id: "vapor", label: "Vaporwave", hint: "Oscuro · rosa chicle y cian", colors: ["#ff71ce", "#01cdfe", "#170a2b"] },
  { id: "forest", label: "Bosque", hint: "Oscuro · musgo y dorado", colors: ["#a3d977", "#e8b04b", "#0b120c"] },
  { id: "ruby", label: "Rubí", hint: "Oscuro · rojo intenso y oro", colors: ["#ff3b4f", "#ffb547", "#120709"] },
  { id: "mono", label: "Monocromo", hint: "Negro y blanco, sin color", colors: ["#f5f5f5", "#8a8a8a", "#0a0a0a"] },
  { id: "light", label: "Claro", hint: "Claro · rosa y violeta", colors: ["#e0187f", "#6a3de8", "#f6f2ff"] },
  {
    id: "bruma",
    label: "Bruma",
    hint: "Claro · difuminado con los colores de la portada",
    colors: ["#d81b60", "#ffb38a", "#f6f0e8"],
    swatch: "radial-gradient(circle at 25% 30%, #e53959 0 22%, transparent 55%), radial-gradient(circle at 75% 70%, #ffb07a 0 20%, transparent 55%), #f6f0e8",
  },
  { id: "peach", label: "Durazno", hint: "Claro · crema y naranja", colors: ["#e8742a", "#c2410c", "#f8e6d4"] },
];

interface Props {
  theme: ThemeId;
  onTheme: (theme: ThemeId) => void;
}

export const ThemePicker = ({ theme, onTheme }: Props) => (
  <Popover>
    <PopoverTrigger asChild>
      <Button variant="ghost" size="icon-md" shape="pill" aria-label="Cambiar tema">
        <Palette size={18} />
      </Button>
    </PopoverTrigger>
    <PopoverContent align="end" className={styles.pop}>
      <strong>Tema</strong>
      <div className={styles.scroll}>
      {THEMES.map((t) => (
        <button
          key={t.id}
          type="button"
          className={`${styles.item} ${theme === t.id ? styles.on : ""}`}
          onClick={() => onTheme(t.id)}
        >
          <span
            className={styles.swatch}
            style={{
              background: t.swatch ?? `linear-gradient(135deg, ${t.colors[0]}, ${t.colors[1]})`,
              borderColor: t.colors[2],
            }}
          />
          <span className={styles.text}>
            <span className={styles.name}>{t.label}</span>
            <span className={styles.hint}>{t.hint}</span>
          </span>
          {theme === t.id && <Check size={16} />}
        </button>
      ))}
      </div>
    </PopoverContent>
  </Popover>
);