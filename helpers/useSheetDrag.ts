import { useRef, type PointerEvent, type RefObject } from "react";

/** Hojas que salen de abajo: se cierran bajando la rayita con el dedo, o regresan si te arrepientes. */
export function useSheetDrag(sheet: RefObject<HTMLElement | null>, overlay: RefObject<HTMLElement | null>, close: () => void) {
  const drag = useRef<{ y: number; dy: number; at: number; speed: number } | null>(null);

  const place = (dy: number, ms: number) => {
    const el = sheet.current;
    if (!el) return;
    const move = ms ? `${ms}ms cubic-bezier(0.2, 0.8, 0.3, 1)` : "";
    el.style.transition = ms ? `transform ${move}` : "none";
    el.style.transform = dy ? `translateY(${dy}px)` : "";
    if (overlay.current) {
      overlay.current.style.transition = ms ? `opacity ${move}` : "none";
      overlay.current.style.opacity = dy ? String(Math.max(0, 1 - dy / el.offsetHeight)) : "";
    }
  };

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { y: e.clientY, dy: 0, at: e.timeStamp, speed: 0 };
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const dy = Math.max(0, e.clientY - d.y);
    const dt = Math.max(1, e.timeStamp - d.at);
    d.speed = d.speed * 0.6 + ((dy - d.dy) / dt) * 0.4;
    d.dy = dy;
    d.at = e.timeStamp;
    place(dy, 0);
  };
  const end = (e: PointerEvent<HTMLElement>, cancelled: boolean) => {
    const d = drag.current;
    drag.current = null;
    const el = sheet.current;
    if (!d || !el) return;
    // Un dedo que se detuvo antes de soltar ya no lleva impulso.
    const flick = e.timeStamp - d.at < 80 && d.speed > 0.5 && d.dy > 24;
    if (cancelled || (!flick && d.dy < Math.max(72, Math.min(140, el.offsetHeight * 0.3)))) {
      place(0, 260);
      return;
    }
    place(el.offsetHeight + 24, 190);
    window.setTimeout(() => {
      close();
      // Si la hoja decidió quedarse abierta, vuelve a su lugar.
      window.setTimeout(() => sheet.current && place(0, 200), 80);
    }, 180);
  };
  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: (e: PointerEvent<HTMLElement>) => end(e, false),
    onPointerCancel: (e: PointerEvent<HTMLElement>) => end(e, true),
  };
}
