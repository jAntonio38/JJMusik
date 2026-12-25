// Torre de radio. Con la radio sonando (`onAir`) se enciende la luz roja de la punta, que parpadea
// como las de verdad, y salen ondas a los lados. Apagada, la luz se ve como un foco sin prender. Lo que se mueve va en capas aparte: así lo anima el
// chip gráfico y no gasta batería. El tamaño va en `style` porque los botones fijan el de sus iconos.
import styles from "./RadioTower.module.css";

interface Props {
  size?: number;
  /** Transmitiendo: las ondas se encienden una tras otra. */
  onAir?: boolean;
}

export const RadioTower = ({ size = 22, onAir = false }: Props) => {
  const svg = {
    style: { width: size, height: size },
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  } as const;
  return (
    <span className={`${styles.tower} ${onAir ? styles.onAir : ""}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg {...svg} className={styles.wave}>
        <path d="M7.6 2.7a5 5 0 0 0 0 5.2M16.4 2.7a5 5 0 0 1 0 5.2" />
      </svg>
      <svg {...svg} className={styles.wave}>
        <path d="M4.3 .9a8.8 8.8 0 0 0 0 8.8M19.7 .9a8.8 8.8 0 0 1 0 8.8" />
      </svg>
      <svg {...svg}>
        <path d="M12 8.2 6.4 22.8M12 8.2l5.6 14.6" />
        <path d="M10.1 13.4h3.8M8.2 18.2h7.6M10.1 13.4l5.7 4.8M13.9 13.4l-5.7 4.8" strokeWidth="1.2" />
      </svg>
      <svg {...svg} className={styles.halo}>
        <circle cx="12" cy="5.3" r="4.6" fill="#ff2b3d" stroke="none" />
      </svg>
      <svg {...svg}>
        <circle className={styles.lamp} cx="12" cy="5.3" r="2.5" />
      </svg>
    </span>
  );
};
