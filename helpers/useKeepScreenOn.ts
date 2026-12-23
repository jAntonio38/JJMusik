import { useEffect, useState, type RefObject } from "react";
import { holdScreen } from "../app/widget";

/**
 * La pantalla no se apaga sola mientras `ref` está a la vista y `active` es cierto (hay música).
 * `always`: ocupa toda la pantalla, así que siempre está a la vista.
 */
export function useKeepScreenOn(ref: RefObject<HTMLElement | null>, active: boolean, always: boolean) {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!active || always || !el) return;
    // Basta con que ocupe un tercio de la pantalla, o que se vea casi todo si es más pequeño.
    const io = new IntersectionObserver(
      ([e]) => setSeen(e.intersectionRatio > 0.6 || e.intersectionRect.height > window.innerHeight * 0.33),
      { threshold: [0, 0.2, 0.35, 0.5, 0.65, 0.8, 1] },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      setSeen(false);
    };
  }, [ref, active, always]);
  const on = active && (always || seen);
  useEffect(() => (on ? holdScreen() : undefined), [on]);
}
