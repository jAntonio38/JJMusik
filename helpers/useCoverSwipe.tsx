import { useRef } from "react";

/**
 * Deslizar la portada para cambiar de canción: a la izquierda la siguiente, a la derecha la anterior.
 * La portada sigue al dedo; si no se desliza lo suficiente, vuelve a su sitio.
 * El desplazamiento vertical de la página sigue funcionando (touch-action: pan-y en el elemento).
 */
const EDGE = 24; // px junto a los bordes: el gesto "atrás" de Android y la barra lateral
const START = 12; // px antes de decidir si el gesto es horizontal

export function useCoverSwipe({
  onNext,
  onPrev,
  enabled = true,
}: {
  onNext: () => void;
  onPrev: () => void;
  enabled?: boolean;
}) {
  const targetRef = useRef<HTMLElement | null>(null);
  const zoneRef = useRef<HTMLElement | null>(null);
  const g = useRef<{
    id: number;
    x: number;
    y: number;
    t: number;
    state: "pending" | "drag";
    dx: number;
    lastX: number;
    lastT: number;
    v: number;
  } | null>(null);
  const suppressClick = useRef(false);
  const latest = useRef({ onNext, onPrev });
  latest.current = { onNext, onPrev };

  const el = () => targetRef.current ?? zoneRef.current;

  const paint = (dx: number, animate: boolean) => {
    const node = el();
    if (!node) return;
    const w = node.getBoundingClientRect().width || 300;
    node.style.transition = animate ? "transform 0.28s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.28s ease" : "none";
    node.style.transform = dx ? `translateX(${dx}px) rotate(${(dx / w) * 4}deg)` : "";
    node.style.opacity = dx ? String(Math.max(0.35, 1 - Math.abs(dx) / (w * 1.4))) : "";
  };

  const finish = (dx: number, v: number) => {
    const node = el();
    const w = node?.getBoundingClientRect().width || 300;
    const go = Math.abs(dx) > Math.max(w * 0.25, 72) || (Math.abs(v) > 0.45 && Math.abs(dx) > 40 && Math.sign(v) === Math.sign(dx));
    if (!go || !node) {
      paint(0, true);
      return;
    }
    const dir = dx < 0 ? -1 : 1;
    paint(dir * w * 1.1, true);
    window.setTimeout(() => {
      if (dir < 0) latest.current.onNext();
      else latest.current.onPrev();
      // La portada nueva entra desde el lado contrario.
      node.style.transition = "none";
      node.style.transform = `translateX(${-dir * w * 0.6}px)`;
      node.style.opacity = "0";
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          node.style.transition = "transform 0.34s cubic-bezier(0.2, 0.8, 0.2, 1), opacity 0.3s ease";
          node.style.transform = "";
          node.style.opacity = "";
        }),
      );
    }, 200);
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (!enabled || !e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
    if (e.clientX < EDGE || e.clientX > window.innerWidth - EDGE) return;
    g.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      t: performance.now(),
      state: "pending",
      dx: 0,
      lastX: e.clientX,
      lastT: performance.now(),
      v: 0,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const s = g.current;
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (s.state === "pending") {
      if (Math.abs(dy) > START && Math.abs(dy) > Math.abs(dx)) {
        g.current = null; // desplazamiento vertical: no es nuestro
        return;
      }
      if (Math.abs(dx) < START || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      s.state = "drag";
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // sin captura también funciona
      }
    }
    const now = performance.now();
    const dt = Math.max(1, now - s.lastT);
    s.v = 0.7 * ((e.clientX - s.lastX) / dt) + 0.3 * s.v;
    s.lastX = e.clientX;
    s.lastT = now;
    s.dx = dx;
    paint(dx, false);
  };

  const end = (e: React.PointerEvent<HTMLElement>) => {
    const s = g.current;
    if (!s || e.pointerId !== s.id) return;
    g.current = null;
    if (s.state !== "drag") return;
    suppressClick.current = true;
    window.setTimeout(() => (suppressClick.current = false), 50);
    finish(s.dx, s.v);
  };

  const onPointerCancel = (e: React.PointerEvent<HTMLElement>) => {
    const s = g.current;
    if (!s || e.pointerId !== s.id) return;
    g.current = null;
    if (s.state === "drag") paint(0, true);
  };

  const onClickCapture = (e: React.MouseEvent) => {
    if (suppressClick.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  return {
    targetRef,
    zoneRef,
    bind: { onPointerDown, onPointerMove, onPointerUp: end, onPointerCancel, onClickCapture },
  };
}
