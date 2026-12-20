// Mantener presionado (o clic derecho) sobre un elemento. Devuelve props para el elemento
// y evita que, al soltar, el toque cuente además como un clic normal.
import { useRef } from "react";

const HOLD_MS = 480;
const MOVE_TOLERANCE = 10;

export function useLongPress() {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);

  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  };

  return (onLongPress: () => void) => {
    const fire = () => {
      cancel();
      fired.current = true;
      try {
        navigator.vibrate?.(12);
      } catch {
        // Sin vibración.
      }
      onLongPress();
    };
    return {
      onPointerDown: (e: React.PointerEvent) => {
        // Cada pulsación nueva empieza de cero (si no, un clic derecho anterior bloquearía este).
        fired.current = false;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        start.current = { x: e.clientX, y: e.clientY };
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(fire, HOLD_MS);
      },
      onPointerMove: (e: React.PointerEvent) => {
        const s = start.current;
        if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > MOVE_TOLERANCE) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        // Android también lanza "contextmenu" al mantener presionado: no abrir dos veces.
        if (!fired.current) fire();
      },
      onClickCapture: (e: React.MouseEvent) => {
        if (fired.current) {
          e.preventDefault();
          e.stopPropagation();
          fired.current = false;
        }
      },
    };
  };
}
