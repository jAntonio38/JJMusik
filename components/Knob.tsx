import { useRef } from "react";
import styles from "./Knob.module.css";

interface Props {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}

const SWEEP = 270; // knob turns from -135° to +135°
const CX = 36;
const CY = 36;

// Angle in degrees, 0 = 12 o'clock, clockwise.
const point = (angle: number, r: number) => {
  const a = (angle * Math.PI) / 180;
  return { x: CX + r * Math.sin(a), y: CY - r * Math.cos(a) };
};

const arc = (from: number, to: number, r: number) => {
  const [a0, a1] = from <= to ? [from, to] : [to, from];
  if (a1 - a0 < 0.5) return "";
  const s = point(a0, r);
  const e = point(a1, r);
  return `M ${s.x} ${s.y} A ${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${e.x} ${e.y}`;
};

/** Rotary knob: drag up/down, use the arrow keys, or double-click to center it. */
export const Knob = ({ label, value, onChange, min = -12, max = 12, step = 1, unit = "dB" }: Props) => {
  const drag = useRef<{ y: number; v: number } | null>(null);

  const snap = (v: number) =>
    Math.min(max, Math.max(min, Math.round(v / step) * step));
  const toAngle = (v: number) => -135 + ((v - min) / (max - min)) * SWEEP;
  const angle = toAngle(value);
  const zero = toAngle(Math.min(max, Math.max(min, 0)));

  const onKeyDown = (e: React.KeyboardEvent) => {
    const big = step * 3;
    const map: Record<string, number> = {
      ArrowUp: value + step,
      ArrowRight: value + step,
      ArrowDown: value - step,
      ArrowLeft: value - step,
      PageUp: value + big,
      PageDown: value - big,
      Home: min,
      End: max,
    };
    if (e.key in map) {
      e.preventDefault();
      onChange(snap(map[e.key]));
    }
  };

  return (
    <div className={styles.knob}>
      <div
        className={styles.dial}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={`${value > 0 ? "+" : ""}${value} ${unit}`}
        onKeyDown={onKeyDown}
        onDoubleClick={() => onChange(snap(0))}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { y: e.clientY, v: value };
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const dy = drag.current.y - e.clientY;
          onChange(snap(drag.current.v + dy * ((max - min) / 150)));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        <svg viewBox="0 0 72 72" width="72" height="72" aria-hidden="true">
          <path d={arc(-135, 135, 31)} className={styles.track} />
          <path d={arc(zero, angle, 31)} className={styles.value} />
          <circle cx={CX} cy={CY} r="22" className={styles.body} />
          <circle cx={CX} cy={CY} r="22" className={styles.rim} />
          <g transform={`rotate(${angle} ${CX} ${CY})`}>
            <line x1={CX} y1="18" x2={CX} y2="27" className={styles.pointer} />
          </g>
        </svg>
      </div>
      <span className={styles.label}>{label}</span>
      <span className={styles.readout}>
        {value > 0 ? "+" : ""}
        {value} {unit}
      </span>
    </div>
  );
};