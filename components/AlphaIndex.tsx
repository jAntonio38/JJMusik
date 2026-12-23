import { useEffect, useRef, useState } from "react";
import styles from "./AlphaIndex.module.css";

export const LETTERS = [..."#ABCDEFGHIJKLMNÑOPQRSTUVWXYZ"];

/** Letra con la que se busca un texto: sin acentos, con Ñ aparte; números y símbolos van en #. */
export function letterOf(text: string): string {
  const c = text.trim().charAt(0).toUpperCase();
  if (c === "Ñ") return "Ñ";
  const base = c.normalize("NFD").charAt(0);
  return base >= "A" && base <= "Z" ? base : "#";
}

/** La primera fila de cada letra (para marcarla con data-letra). */
export function firstOfLetter<T>(list: T[], text: (x: T) => string): Map<T, string> {
  const seen = new Set<string>();
  const out = new Map<T, string>();
  for (const x of list) {
    const l = letterOf(text(x));
    if (seen.has(l)) continue;
    seen.add(l);
    out.set(x, l);
  }
  return out;
}

interface Props {
  /** Letras que sí tienen canciones. */
  has: ReadonlySet<string>;
  /** Contenedor que se desplaza; sus filas llevan data-letra. */
  box: React.RefObject<HTMLDivElement | null>;
}

/** Columna A–Z a la derecha: se toca o se desliza el dedo y la lista salta a esa letra. */
export const AlphaIndex = ({ has, box }: Props) => {
  const bar = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState<string | null>(null);
  const last = useRef<string | null>(null);

  /** Letra con canciones más cercana hacia abajo (o, si no hay, hacia arriba). */
  const nearest = (l: string) => {
    const i = LETTERS.indexOf(l);
    return LETTERS.slice(i).find((x) => has.has(x)) ?? LETTERS.slice(0, i).reverse().find((x) => has.has(x)) ?? null;
  };
  const go = (l: string) => {
    if (l === last.current) return;
    last.current = l;
    setNow(l);
    const target = nearest(l);
    const el = target && box.current?.querySelector<HTMLElement>(`[data-letra="${target}"]`);
    if (el && box.current) {
      const top = el.getBoundingClientRect().top - box.current.getBoundingClientRect().top + box.current.scrollTop;
      box.current.scrollTo({ top: Math.max(0, top - 6), behavior: "instant" });
    }
    try {
      navigator.vibrate?.(6);
    } catch {
      // sin vibración
    }
  };
  const at = (y: number) => {
    const r = bar.current!.getBoundingClientRect();
    const i = Math.floor(((y - r.top) / r.height) * LETTERS.length);
    return LETTERS[Math.max(0, Math.min(LETTERS.length - 1, i))];
  };
  const end = () => {
    last.current = null;
    setNow(null);
  };

  // Que deslizar por las letras no cierre el menú ni mueva la lista.
  useEffect(() => {
    const el = bar.current;
    if (!el) return;
    const hold = (e: TouchEvent) => e.stopPropagation();
    const block = (e: TouchEvent) => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", hold, { passive: true });
    el.addEventListener("touchmove", block, { passive: false });
    el.addEventListener("touchend", hold);
    return () => {
      el.removeEventListener("touchstart", hold);
      el.removeEventListener("touchmove", block);
      el.removeEventListener("touchend", hold);
    };
  }, []);

  return (
    <div className={styles.wrap}>
      {now && (
        <span className={styles.bubble} style={{ top: `${((LETTERS.indexOf(now) + 0.5) / LETTERS.length) * 100}%` }} aria-hidden="true">
          {now}
        </span>
      )}
      <div
        ref={bar}
        className={`${styles.bar} ${now ? styles.active : ""}`}
        role="group"
        aria-label="Ir a una letra"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          go(at(e.clientY));
        }}
        onPointerMove={(e) => {
          if (last.current !== null) go(at(e.clientY));
        }}
        onPointerUp={end}
        onPointerCancel={end}
      >
        {LETTERS.map((l) => (
          <button
            key={l}
            type="button"
            disabled={!has.has(l)}
            aria-label={l === "#" ? "Ir a números y símbolos" : `Ir a la ${l}`}
            className={now === l ? styles.on : ""}
            onKeyDown={(e) => {
              if (e.key !== "Enter" && e.key !== " ") return;
              e.preventDefault();
              go(l);
              end();
            }}
          >
            {l}
          </button>
        ))}
      </div>
    </div>
  );
};
