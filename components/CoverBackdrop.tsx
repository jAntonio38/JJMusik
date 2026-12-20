import { useEffect, useRef, useState } from "react";
import styles from "./CoverBackdrop.module.css";

/**
 * Fondo de toda la pantalla hecho con la propia carátula: se reduce a 48×48,
 * se desenfoca una sola vez en un canvas y se estira. Así se ven los colores
 * de la portada fundiéndose entre sí sin el coste de un blur enorme en cada
 * fotograma (importante en el móvil). Las capas giran muy despacio mientras suena.
 */
async function softCover(url: string): Promise<string | null> {
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const size = 48;
    const small = document.createElement("canvas");
    small.width = small.height = size;
    const sctx = small.getContext("2d");
    if (!sctx) return null;
    sctx.drawImage(img, 0, 0, size, size);
    const out = document.createElement("canvas");
    out.width = out.height = size;
    const octx = out.getContext("2d");
    if (!octx) return null;
    // Margen para que el desenfoque no oscurezca los bordes.
    octx.filter = "blur(9px) saturate(1.7)";
    octx.drawImage(small, -12, -12, size + 24, size + 24);
    return out.toDataURL("image/png");
  } catch {
    return null;
  }
}

interface Props {
  coverUrl?: string;
  playing: boolean;
  style?: React.CSSProperties;
}

export const CoverBackdrop = ({ coverUrl, playing, style }: Props) => {
  // Dos capas como mucho: la nueva aparece encima de la anterior y luego esta se quita.
  const [layers, setLayers] = useState<{ id: number; src: string }[]>([]);
  const nextId = useRef(0);

  useEffect(() => {
    let alive = true;
    if (!coverUrl) {
      setLayers([]);
      return;
    }
    void softCover(coverUrl).then((src) => {
      if (!alive || !src) return;
      const id = ++nextId.current;
      setLayers((l) => [...l.slice(-1), { id, src }]);
      window.setTimeout(() => alive && setLayers((l) => l.filter((x) => x.id >= id)), 1600);
    });
    return () => {
      alive = false;
    };
  }, [coverUrl]);

  return (
    <div className={styles.root} data-playing={playing ? "" : undefined} style={style} aria-hidden="true">
      {layers.map((l) => (
        <div key={l.id} className={styles.layer}>
          <img src={l.src} alt="" className={`${styles.blob} ${styles.a}`} />
          <img src={l.src} alt="" className={`${styles.blob} ${styles.b}`} />
          <img src={l.src} alt="" className={`${styles.blob} ${styles.c}`} />
        </div>
      ))}
      <div className={styles.shade} />
    </div>
  );
};
