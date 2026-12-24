// Torre de radio con su luz roja en la punta. La luz parpadea como las de verdad y, con la radio
// sonando (`onAir`), salen ondas a los lados. El tamaño va en `style` porque los botones fijan el
// de sus iconos, y la torre necesita más.
import styles from "./RadioTower.module.css";

interface Props {
  size?: number;
  /** Transmitiendo: las ondas se encienden una tras otra. */
  onAir?: boolean;
}

export const RadioTower = ({ size = 22, onAir = false }: Props) => (
  <svg className={`${styles.tower} ${onAir ? styles.onAir : ""}`} style={{ width: size, height: size }} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <g className={styles.waves}>
      <path d="M7.6 2.7a5 5 0 0 0 0 5.2M16.4 2.7a5 5 0 0 1 0 5.2" />
      <path d="M4.3 .9a8.8 8.8 0 0 0 0 8.8M19.7 .9a8.8 8.8 0 0 1 0 8.8" />
    </g>
    <path d="M12 8.2 6.4 22.8M12 8.2l5.6 14.6" />
    <path d="M10.1 13.4h3.8M8.2 18.2h7.6M10.1 13.4l5.7 4.8M13.9 13.4l-5.7 4.8" strokeWidth="1.2" />
    <circle className={styles.halo} cx="12" cy="5.3" r="4.6" />
    <circle className={styles.lamp} cx="12" cy="5.3" r="2.5" />
  </svg>
);
