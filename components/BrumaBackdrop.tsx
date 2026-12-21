import { useEffect, useState } from "react";
import type { CoverPalette } from "../helpers/coverColors";
import styles from "./BrumaBackdrop.module.css";

/**
 * Fondo del tema «Bruma»: la portada arriba, fundida en un fondo crema con manchas
 * difuminadas de sus colores. Se pinta una sola vez en un canvas pequeño (con el blur
 * ya hecho) y se estira: nada de filtros pesados mientras suena la música.
 */
const CREAM = "#f6f0e8";

async function paint(url: string | undefined, p: CoverPalette | null): Promise<string | null> {
  try {
    const W = 90;
    const H = 180;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = CREAM;
    ctx.fillRect(0, 0, W, H);
    if (url) {
      const img = new Image();
      img.src = url;
      await img.decode();
      ctx.globalAlpha = 0.95;
      ctx.drawImage(img, -8, -10, W + 16, W + 16);
      ctx.globalAlpha = 1;
    }
    // Manchas de color de la portada sobre el crema.
    const blobs: [number, number, number, string | undefined, number][] = [
      [0.15, 0.55, 0.55, p?.accent, 0.55],
      [0.9, 0.62, 0.5, p?.accent2, 0.45],
      [0.5, 0.86, 0.6, p?.mid, 0.35],
      [0.05, 0.95, 0.45, p?.accent2, 0.3],
    ];
    for (const [x, y, r, color, a] of blobs) {
      if (!color) continue;
      const g = ctx.createRadialGradient(x * W, y * H, 0, x * W, y * H, r * W);
      ctx.globalAlpha = a;
      g.addColorStop(0, color);
      g.addColorStop(1, "transparent");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    }
    ctx.globalAlpha = 1;
    const out = document.createElement("canvas");
    out.width = W;
    out.height = H;
    const o = out.getContext("2d");
    if (!o) return null;
    o.fillStyle = CREAM;
    o.fillRect(0, 0, W, H);
    o.filter = "blur(7px) saturate(1.25)";
    o.drawImage(c, -10, -10, W + 20, H + 20);
    return out.toDataURL("image/png");
  } catch {
    return null;
  }
}

export const BrumaBackdrop = ({ coverUrl, palette }: { coverUrl?: string; palette: CoverPalette | null }) => {
  const [layers, setLayers] = useState<{ id: number; src: string }[]>([]);
  useEffect(() => {
    let alive = true;
    if (!coverUrl && !palette) {
      setLayers([]);
      return;
    }
    void paint(coverUrl, palette).then((src) => {
      if (!alive || !src) return;
      const id = Date.now();
      setLayers((l) => [...l.slice(-1), { id, src }]);
      window.setTimeout(() => alive && setLayers((l) => l.filter((x) => x.id >= id)), 1400);
    });
    return () => {
      alive = false;
    };
  }, [coverUrl, palette]);

  return (
    <div className={styles.root} aria-hidden="true">
      {layers.map((l) => (
        <div key={l.id} className={styles.layer} style={{ backgroundImage: `url(${l.src})` }} />
      ))}
      <div className={styles.wash} />
    </div>
  );
};
