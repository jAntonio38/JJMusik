import { useEffect, useRef, useState } from "react";
import type { Station } from "../helpers/usePlayer";
import styles from "./RadioDial.module.css";

/** Ancho de cada emisora en el dial (igual que en el CSS). */
const STEP = 84;

interface Props {
  stations: Station[];
  current: Station | null;
  live: boolean;
  /** Al soltar el dial sobre una emisora (o tocarla). */
  onTune: (s: Station) => void;
}

/** El dial: se gira con el dedo y, al soltarlo, encaja en la emisora bajo la aguja. */
export const RadioDial = ({ stations, current, live, onTune }: Props) => {
  const ref = useRef<HTMLDivElement>(null);
  const at = Math.max(0, stations.findIndex((s) => s.id === current?.id));
  const [mid, setMid] = useState(at);
  const midRef = useRef(at);
  /** Lo está moviendo la persona (y no la app para seguir a la emisora). */
  const byHand = useRef(false);
  const holding = useRef(false);
  const settle = useRef(0);
  const listRef = useRef(stations);

  useEffect(() => {
    const el = ref.current;
    if (!el || (byHand.current && holding.current)) return;
    const sameList = listRef.current === stations;
    listRef.current = stations;
    byHand.current = false;
    const x = at * STEP;
    midRef.current = at;
    setMid(at);
    if (Math.abs(el.scrollLeft - x) < 2) return;
    const near = Math.abs(el.scrollLeft - x) < STEP * 12;
    el.scrollTo({ left: x, behavior: sameList && near ? "smooth" : "instant" });
  }, [stations, at]);

  // Mientras la pestaña estuvo oculta no se pudo mover: al volver, se coloca en su emisora.
  const atRef = useRef(at);
  atRef.current = at;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (!width && el.clientWidth) {
        byHand.current = false;
        midRef.current = atRef.current;
        setMid(atRef.current);
        el.scrollTo({ left: atRef.current * STEP, behavior: "instant" });
      }
      width = el.clientWidth;
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const land = () => {
    window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      if (holding.current) return;
      if (!byHand.current) return;
      byHand.current = false;
      const st = stations[midRef.current];
      if (st && st.id !== current?.id) onTune(st);
    }, 220);
  };
  useEffect(() => () => window.clearTimeout(settle.current), []);

  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    const i = Math.max(0, Math.min(stations.length - 1, Math.round(el.scrollLeft / STEP)));
    if (i !== midRef.current) {
      midRef.current = i;
      setMid(i);
      if (byHand.current) {
        try {
          navigator.vibrate?.(4);
        } catch {
          // sin vibración
        }
      }
    }
    land();
  };

  const hand = (hold: boolean) => {
    byHand.current = true;
    holding.current = hold;
    if (!hold) land();
  };

  return (
    <div className={`${styles.dial} ${live ? styles.live : ""}`}>
      <div
        ref={ref}
        className={styles.track}
        role="listbox"
        aria-label="Dial de emisoras"
        tabIndex={0}
        onScroll={onScroll}
        onTouchStart={() => hand(true)}
        onTouchEnd={() => hand(false)}
        onTouchCancel={() => hand(false)}
        onWheel={() => hand(false)}
        onKeyDown={(e) => {
          const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
          if (!d || e.target !== e.currentTarget) return;
          e.preventDefault();
          const st = stations[at + d];
          if (st) onTune(st);
        }}
      >
        <span className={styles.pad} />
        {stations.map((s, i) => (
          <button
            key={s.id}
            type="button"
            role="option"
            aria-selected={i === at}
            tabIndex={-1}
            className={`${styles.stop} ${i === mid ? styles.mid : ""}`}
            onClick={() => {
              byHand.current = false;
              onTune(s);
            }}
          >
            <span className={styles.freq}>{s.freq?.replace(" ", " ") ?? "•"}</span>
            <span className={styles.name}>{s.name}</span>
            <span className={styles.ticks} />
          </button>
        ))}
        <span className={styles.pad} />
      </div>
      <span className={styles.needle} aria-hidden="true" />
    </div>
  );
};
