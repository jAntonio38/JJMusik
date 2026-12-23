import type { CSSProperties } from "react";
import type { CoverPalette } from "./coverColors";

/** Colores de la tarjeta según la portada; sin portada, los del tema (ver CoverCard.module.css). */
export const cardVars = (p: CoverPalette | null): CSSProperties =>
  (p ? { "--ly-1": p.base, "--ly-2": p.accent2, "--ly-3": p.deep, "--ly-hi": p.accent } : {}) as CSSProperties;
