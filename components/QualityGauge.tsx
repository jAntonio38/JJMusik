import { useEffect, useState } from "react";
import type { Quality } from "../helpers/audioQuality";
import styles from "./QualityGauge.module.css";

/** El arco va de -120° a 120° (0 arriba). */
const FROM = -120;
const SWEEP = 240;
const ZONES: [number, number, string][] = [
  [0, 70, "var(--q-1)"],
  [70, 85, "var(--q-2)"],
  [85, 95, "var(--q-3)"],
  [95, 100, "var(--q-4)"],
];

const point = (deg: number, r: number) => {
  const a = ((deg - 90) * Math.PI) / 180;
  return [100 + Math.cos(a) * r, 100 + Math.sin(a) * r];
};
const arc = (a: number, b: number, r: number) => {
  const [x0, y0] = point(a, r);
  const [x1, y1] = point(b, r);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${b - a > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};
/** Los números altos ocupan más arco: ahí es donde están casi todas las canciones. */
const angle = (score: number) => FROM + SWEEP * (score / 100) ** 1.7;

/** Velocímetro de calidad: aguja, número y zonas de color. */
export const QualityGauge = ({ quality }: { quality: Quality | null }) => {
  const [shown, setShown] = useState(0);
  const target = quality?.score ?? 0;
  // La aguja sale de cero al abrir y luego se mueve de un valor a otro.
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(target));
    return () => cancelAnimationFrame(id);
  }, [target]);
  const zone = quality ? ZONES.find(([a, b]) => quality.score >= a && (quality.score < b || b === 100))![2] : "currentColor";
  return (
    <div
      className={styles.gauge}
      style={{ "--zone": zone } as React.CSSProperties}
      role="img"
      aria-label={quality ? `Calidad ${quality.score} de 100: ${quality.word}` : "Calidad sin calcular"}
    >
      <svg viewBox="0 0 200 172" aria-hidden="true">
        {ZONES.map(([a, b, c]) => {
          const lit = !!quality && quality.score >= a;
          return <path key={a} d={arc(angle(a) + (a ? 1.6 : 0), angle(b) - (b < 100 ? 1.6 : 0), 84)} stroke={c} className={lit ? styles.lit : styles.zone} />;
        })}
        {[0, 50, 70, 85, 95, 100].map((n) => {
          const [x0, y0] = point(angle(n), 72);
          const [x1, y1] = point(angle(n), 66);
          return <line key={n} x1={x0} y1={y0} x2={x1} y2={y1} className={styles.tick} />;
        })}
        <g className={styles.needle} style={{ transform: `rotate(${angle(shown)}deg)` }}>
          <path d="M97.6 100 L99.4 34 Q100 31.5 100.6 34 L102.4 100 Z" />
        </g>
        <circle cx="100" cy="100" r="8.5" className={styles.hub} />
        <circle cx="100" cy="100" r="3" className={styles.pin} />
      </svg>
      <div className={styles.read}>
        <strong>{quality ? quality.score : "–"}</strong>
        <span>{quality ? quality.word : "Sin datos"}</span>
      </div>
    </div>
  );
};
