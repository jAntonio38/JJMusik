import { Star } from "lucide-react";
import styles from "./StarRating.module.css";

interface Props {
  value: number;
  onChange: (stars: number) => void;
  size?: number;
  className?: string;
}

/** 1–5 stars. Tapping the current value again clears it. */
export const StarRating = ({ value, onChange, size = 16, className }: Props) => (
  <div className={`${styles.stars} ${className ?? ""}`} role="radiogroup" aria-label="Puntuación">
    {[1, 2, 3, 4, 5].map((n) => (
      <button
        key={n}
        type="button"
        role="radio"
        aria-checked={value === n}
        aria-label={`${n} estrella${n > 1 ? "s" : ""}`}
        className={`${styles.star} ${n <= value ? styles.on : ""}`}
        onClick={() => onChange(value === n ? 0 : n)}
      >
        <Star size={size} fill={n <= value ? "currentColor" : "none"} />
      </button>
    ))}
  </div>
);