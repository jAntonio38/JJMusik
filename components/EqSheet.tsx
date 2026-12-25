import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Ear, Headphones, Minus, Plus, Loader2, RotateCcw, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { Knob } from "./Knob";
import { describeRecipe, type EnhanceSettings, type Recipe, type Strength } from "../helpers/enhance";
import { cleanTempo, PITCH_MAX, TEMPO_MAX, TEMPO_MIN, type FxSettings, type Space } from "../helpers/soundFx";
import type { Tone } from "../helpers/usePlayer";
import styles from "./EqSheet.module.css";

// Ganancias (dB) para 60 Hz, 230 Hz, 910 Hz, 3.6 kHz y 14 kHz.
export const EQ_PRESETS: { label: string; gains: number[] }[] = [
  { label: "Plano", gains: [0, 0, 0, 0, 0] },
  { label: "Rock", gains: [4, 2, -2, 3, 4] },
  { label: "Pop", gains: [-1, 2, 4, 2, -1] },
  { label: "Bajos", gains: [7, 4, 0, -1, -2] },
  { label: "Voces", gains: [-2, 0, 4, 4, 1] },
  { label: "Clásica", gains: [3, 2, -1, 2, 3] },
  { label: "Electrónica", gains: [5, 3, 0, 2, 5] },
  { label: "Jazz", gains: [3, 1, -2, 2, 4] },
  { label: "Hip-Hop", gains: [6, 4, -1, 1, 2] },
  { label: "Reggaetón", gains: [7, 4, -1, 2, 3] },
  { label: "Metal", gains: [5, 2, -3, 4, 5] },
  { label: "Acústico", gains: [3, 3, 1, 2, 2] },
  { label: "Cine", gains: [4, 1, -1, 3, 4] },
  { label: "Podcast", gains: [-4, -1, 3, 4, 0] },
  { label: "Agudos", gains: [-1, 0, 1, 4, 7] },
];

const MIN = -12;
const MAX = 12;
const OFF_KEY = "jjmusik-eq-apagado";

interface EqPlayer {
  eq: number[];
  tone: Tone;
  eqBands: number[];
  applyEq: (gains: number[]) => void;
  setEqBand: (index: number, gain: number) => void;
  setTone: (patch: Partial<Tone>) => void;
  enhance: EnhanceSettings;
  setEnhance: (patch: Partial<EnhanceSettings>) => void;
  setComparing: (on: boolean) => void;
  /** undefined: midiéndola. null: se deja como está. */
  recipe: Recipe | null | undefined;
  current: unknown;
  rate: number;
  setRate: (r: number) => void;
  pure: boolean;
  fx: FxSettings;
  setFx: (patch: Partial<FxSettings>) => void;
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  player: EqPlayer;
}

type Saved = { eq: number[]; tone: Tone };

function readOff(): Saved | null {
  try {
    const v = JSON.parse(localStorage.getItem(OFF_KEY) ?? "null") as Saved | null;
    return v && Array.isArray(v.eq) ? v : null;
  } catch {
    return null;
  }
}

const flatTone: Tone = { bass: 0, mid: 0, treble: 0 };
const hz = (f: number) => (f >= 1000 ? `${f / 1000}k` : `${f}`);
const db = (v: number) => (v > 0 ? `+${v}` : `${v}`);
const vibrate = () => {
  try {
    navigator.vibrate?.(5);
  } catch {
    // sin vibración
  }
};

/** Curva suave (Catmull-Rom) que pasa por los puntos de las bandas. */
function smoothPath(pts: { x: number; y: number }[]) {
  if (pts.length < 2) return "";
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[i + 2] ?? p2;
    const c1 = { x: p1.x + (p2.x - p0.x) / 6, y: p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x: p2.x - (p3.x - p1.x) / 6, y: p2.y - (p3.y - p1.y) / 6 };
    d += ` C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

const LEVELS: { id: Strength; label: string }[] = [
  { id: "suave", label: "Suave" },
  { id: "media", label: "Media" },
  { id: "fuerte", label: "Fuerte" },
];

const Enhance = ({ player }: { player: EqPlayer }) => {
  const { enhance, recipe, setComparing } = player;
  const [held, setHeld] = useState(false);
  const hold = (on: boolean) => {
    setHeld(on);
    setComparing(on);
  };
  // Si la hoja se cierra con el dedo puesto, no debe quedarse en «original».
  useEffect(() => () => setComparing(false), [setComparing]);
  const did = recipe ? describeRecipe(recipe) : [];
  return (
    <section className={`${styles.smart} ${enhance.on ? styles.smartOn : ""}`} aria-label="Mejora inteligente">
      <div className={styles.smartHead}>
        <Sparkles size={20} />
        <div>
          <strong>Mejora inteligente</strong>
          <span>Escucha cada canción y ajusta volumen, graves y claridad a su medida</span>
        </div>
        <button type="button" role="switch" aria-checked={enhance.on} aria-label="Mejora inteligente" className={`${styles.switch} ${enhance.on ? styles.switchOn : ""}`} onClick={() => player.setEnhance({ on: !enhance.on })}>
          <span className={styles.knobDot} />
        </button>
      </div>
      {enhance.on && (
        <>
          <div className={styles.did} role="status">
            {!player.current ? (
              <span>Pon una canción para ajustarla</span>
            ) : recipe === undefined ? (
              <span>
                <Loader2 size={14} className={styles.spin} /> Midiendo la canción…
              </span>
            ) : did.length ? (
              did.map((d) => <b key={d}>{d}</b>)
            ) : (
              <span>{recipe ? "Esta canción ya está bien equilibrada" : "Esta canción se deja como está"}</span>
            )}
          </div>
          <div className={styles.smartRow}>
            <div className={styles.levels} role="radiogroup" aria-label="Fuerza de la mejora">
              {LEVELS.map((l) => (
                <button key={l.id} type="button" role="radio" aria-checked={enhance.strength === l.id} onClick={() => player.setEnhance({ strength: l.id })}>
                  {l.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              className={`${styles.compare} ${held ? styles.held : ""}`}
              disabled={!recipe}
              aria-pressed={held}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                hold(true);
              }}
              onPointerUp={() => hold(false)}
              onPointerCancel={() => hold(false)}
              onContextMenu={(e) => e.preventDefault()}
              onKeyDown={(e) => {
                if ((e.key === " " || e.key === "Enter") && !e.repeat) hold(true);
              }}
              onKeyUp={() => held && hold(false)}
              onBlur={() => held && hold(false)}
            >
              <Ear size={16} /> {held ? "Original" : "Mantén para comparar"}
            </button>
          </div>
        </>
      )}
    </section>
  );
};

const Stepper = ({ label, hint, value, text, min, max, step, middle, onChange }: { label: string; hint: string; value: number; text: string; min: number; max: number; step: number; middle: number; onChange: (v: number) => void }) => (
  <div className={styles.stepper}>
    <div className={styles.stepText}>
      <strong>{label}</strong>
      <small>{hint}</small>
      <output>{text}</output>
    </div>
    <div className={styles.stepRow}>
      <button type="button" aria-label={`Bajar ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(value - step)}>
        <Minus size={18} />
      </button>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={text}
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--a": (Math.min(value, middle) - min) / (max - min), "--b": (Math.max(value, middle) - min) / (max - min) } as React.CSSProperties}
        onChange={(e) => onChange(Number(e.target.value))}
      />
      <button type="button" aria-label={`Subir ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(value + step)}>
        <Plus size={18} />
      </button>
    </div>
  </div>
);

const SPACES: { id: Space; label: string; hint: string }[] = [
  { id: "off", label: "Normal", hint: "La música como fue grabada." },
  { id: "3d", label: "3D", hint: "La música suena a tu alrededor. Usa audífonos." },
  { id: "8d", label: "8D", hint: "El sonido gira a tu alrededor. Usa audífonos." },
];

const Effects = ({ player }: { player: EqPlayer }) => {
  const { fx, rate } = player;
  // Mientras se arrastra se ve el número al momento; el tono se aplica medio respiro después.
  const [pitch, setPitch] = useState(fx.pitch);
  useEffect(() => setPitch(fx.pitch), [fx.pitch]);
  const { setFx } = player;
  useEffect(() => {
    if (pitch === fx.pitch) return;
    const t = window.setTimeout(() => setFx({ pitch }), 120);
    return () => window.clearTimeout(t);
  }, [pitch, fx.pitch, setFx]);
  const pct = Math.round(rate * 100);
  return (
    <>
      <div className={styles.section}>
        <span className={styles.label}>
          <Headphones size={15} /> Sonido envolvente
        </span>
        <div className={styles.spaces} role="radiogroup" aria-label="Sonido envolvente">
          {SPACES.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={fx.space === s.id} onClick={() => setFx({ space: s.id })}>
              {s.label}
            </button>
          ))}
        </div>
        <SheetDescription className={styles.fxNote}>{SPACES.find((s) => s.id === fx.space)?.hint}</SheetDescription>
      </div>
      <div className={styles.section}>
        <span className={styles.label}>
          Tempo y tono
          {(pitch !== 0 || rate !== 1) && (
            <button
              type="button"
              className={styles.back}
              onClick={() => {
                setPitch(0);
                setFx({ pitch: 0 });
                player.setRate(1);
              }}
            >
              <RotateCcw size={13} /> Original
            </button>
          )}
        </span>
        <Stepper label="Tempo" hint="Más lenta o más rápida, con la misma voz" value={rate} text={pct === 100 ? "Normal" : `${pct} %`} min={TEMPO_MIN} max={TEMPO_MAX} step={0.05} middle={1} onChange={(v) => player.setRate(cleanTempo(v))} />
        <Stepper label="Tono" hint="Más grave o más aguda, a la misma velocidad" value={pitch} text={pitch === 0 ? "Normal" : `${pitch > 0 ? "+" : "−"}${Math.abs(pitch)}`} min={-PITCH_MAX} max={PITCH_MAX} step={1} middle={0} onChange={(v) => setPitch(Math.max(-PITCH_MAX, Math.min(PITCH_MAX, v)))} />
      </div>
    </>
  );
};

/** Ecualizador: hoja que sale de abajo con barras verticales, curva, predeterminados y tono. */
export const EqSheet = ({ open, onOpenChange, player }: Props) => {
  const { eq, tone, eqBands } = player;
  const [off, setOff] = useState<Saved | null>(() => readOff());
  const [toneOpen, setToneOpen] = useState(false);
  const [tab, setTab] = useState<"eq" | "fx">("eq");
  const fxOn = player.fx.pitch !== 0 || player.fx.space !== "off" || player.rate !== 1;
  const enabled = !off;

  const turnOn = (restore = true) => {
    const saved = off;
    setOff(null);
    try {
      localStorage.removeItem(OFF_KEY);
    } catch {
      // nada
    }
    if (restore && saved) {
      player.applyEq(saved.eq);
      player.setTone(saved.tone);
    }
  };
  const turnOff = () => {
    const saved: Saved = { eq: [...eq], tone: { ...tone } };
    setOff(saved);
    try {
      localStorage.setItem(OFF_KEY, JSON.stringify(saved));
    } catch {
      // nada
    }
    player.applyEq(eq.map(() => 0));
    player.setTone(flatTone);
  };

  // Lo que se ve: apagado muestra los valores guardados, atenuados.
  const shown = off ? off.eq : eq;
  const shownTone = off ? off.tone : tone;

  const setBand = (i: number, v: number) => {
    if (off) {
      // Tocar una barra con el ecualizador apagado lo vuelve a encender con ese cambio.
      const next = off.eq.map((g, j) => (j === i ? v : g));
      turnOn(false);
      player.applyEq(next);
      player.setTone(off.tone);
      return;
    }
    player.setEqBand(i, v);
  };

  const preset = useMemo(
    () => EQ_PRESETS.find((p) => p.gains.every((g, i) => g === shown[i]))?.label ?? null,
    [shown],
  );

  const applyPreset = (gains: number[]) => {
    if (off) turnOn(false);
    if (off) player.setTone(off.tone);
    player.applyEq(gains);
  };

  const reset = () => {
    if (off) turnOn(false);
    player.applyEq(eqBands.map(() => 0));
    player.setTone(flatTone);
  };

  // ---- gráfica
  const W = 320;
  const H = 180;
  const PADX = 32;
  const PADY = 16;
  const colX = (i: number) => PADX + (i * (W - 2 * PADX)) / Math.max(1, eqBands.length - 1);
  const valY = (v: number) => PADY + ((MAX - v) / (MAX - MIN)) * (H - 2 * PADY);
  const zeroY = valY(0);
  const pts = shown.map((v, i) => ({ x: colX(i), y: valY(v) }));
  const curve = smoothPath([{ x: 0, y: pts[0]?.y ?? zeroY }, ...pts, { x: W, y: pts[pts.length - 1]?.y ?? zeroY }]);
  const area = `${curve} L ${W} ${zeroY} L 0 ${zeroY} Z`;

  const graph = useRef<SVGSVGElement>(null);
  const drag = useRef<{ i: number; last: number } | null>(null);
  const tap = useRef<{ i: number; t: number }>({ i: -1, t: 0 });

  const valueAt = (clientY: number) => {
    const r = graph.current?.getBoundingClientRect();
    if (!r) return 0;
    const y = ((clientY - r.top) / r.height) * H;
    const v = MAX - ((y - PADY) / (H - 2 * PADY)) * (MAX - MIN);
    return Math.round(Math.min(MAX, Math.max(MIN, v)));
  };
  const bandAt = (clientX: number) => {
    const r = graph.current?.getBoundingClientRect();
    if (!r) return 0;
    const x = ((clientX - r.left) / r.width) * W;
    let best = 0;
    eqBands.forEach((_, i) => {
      if (Math.abs(colX(i) - x) < Math.abs(colX(best) - x)) best = i;
    });
    return best;
  };

  const move = (i: number, v: number) => {
    const d = drag.current;
    if (d && d.last !== v) {
      if ((d.last < 0 && v >= 0) || (d.last > 0 && v <= 0)) vibrate();
      d.last = v;
    }
    if (v !== shown[i]) setBand(i, v);
  };

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const i = bandAt(e.clientX);
    const now = performance.now();
    // Doble toque en una barra: vuelve a 0 dB.
    if (tap.current.i === i && now - tap.current.t < 320) {
      tap.current = { i: -1, t: 0 };
      drag.current = null;
      if (shown[i] !== 0) {
        vibrate();
        setBand(i, 0);
      }
      return;
    }
    tap.current = { i, t: now };
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { i, last: shown[i] };
    move(i, valueAt(e.clientY));
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    move(d.i, valueAt(e.clientY));
  };
  const onUp = () => {
    drag.current = null;
  };

  const onKey = (i: number) => (e: React.KeyboardEvent) => {
    const map: Record<string, number> = {
      ArrowUp: shown[i] + 1,
      ArrowRight: shown[i] + 1,
      ArrowDown: shown[i] - 1,
      ArrowLeft: shown[i] - 1,
      PageUp: shown[i] + 3,
      PageDown: shown[i] - 3,
      Home: MAX,
      End: MIN,
      "0": 0,
    };
    if (e.key in map) {
      e.preventDefault();
      setBand(i, Math.min(MAX, Math.max(MIN, map[e.key])));
    }
  };

  // ---- arrastrar el asa hacia abajo para cerrar
  const content = useRef<HTMLDivElement>(null);
  const grab = useRef<{ y: number; dy: number } | null>(null);
  const onGrabDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = { y: e.clientY, dy: 0 };
    if (content.current) content.current.style.transition = "none";
  };
  const onGrabMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = grab.current;
    if (!g || !content.current) return;
    g.dy = Math.max(0, e.clientY - g.y);
    content.current.style.transform = `translateY(${g.dy}px)`;
  };
  const onGrabUp = () => {
    const g = grab.current;
    grab.current = null;
    const el = content.current;
    if (!el || !g) return;
    el.style.transition = "transform 0.22s ease";
    if (g.dy > 90) {
      el.style.transform = "translateY(100%)";
      window.setTimeout(() => onOpenChange(false), 180);
    } else {
      el.style.transform = "";
    }
  };
  useEffect(() => {
    if (open && content.current) {
      content.current.style.transform = "";
      content.current.style.transition = "";
    }
  }, [open]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" hideClose dragToClose={false} className={styles.sheet} ref={content}>
        <div
          className={styles.grabZone}
          onPointerDown={onGrabDown}
          onPointerMove={onGrabMove}
          onPointerUp={onGrabUp}
          onPointerCancel={onGrabUp}
          aria-hidden="true"
        >
          <span className={styles.grab} />
        </div>

        <div className={styles.head}>
          <SlidersHorizontal size={20} className={styles.headIcon} />
          <SheetTitle className={styles.title}>{tab === "fx" ? "Efectos" : "Ecualizador"}</SheetTitle>
          {tab === "eq" && (
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="Ecualizador activado"
              className={`${styles.switch} ${enabled ? styles.switchOn : ""}`}
              onClick={() => (enabled ? turnOff() : turnOn())}
            >
              <span className={styles.knobDot} />
            </button>
          )}
          <SheetClose className={styles.close} aria-label="Cerrar">
            <X size={18} />
          </SheetClose>
        </div>

        <div className={styles.tabs} role="tablist" aria-label="Sonido">
          {([["eq", "Ecualizador"], ["fx", "Efectos"]] as const).map(([id, name]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
              {name}
              {id === "fx" && fxOn && <i aria-label="activos" />}
            </button>
          ))}
        </div>

        {player.pure && <p className={styles.pure}>El modo bit-perfect está encendido, así que nada de esto cambia el sonido. Apágalo en la pestaña «Salida» para usarlo.</p>}

        {tab === "fx" ? (
          <Effects player={player} />
        ) : (
          <>
        <Enhance player={player} />

        <SheetDescription className={styles.desc}>
          {enabled
            ? "Desliza cada barra hacia arriba o abajo. Doble toque para dejarla en 0."
            : "Apagado: suena sin cambios. Tus ajustes se guardan para cuando lo enciendas."}
        </SheetDescription>

        <div className={`${styles.graphBox} ${enabled ? "" : styles.dim}`}>
          <div className={styles.values}>
            {shown.map((v, i) => (
              <span key={eqBands[i]} style={{ left: `${(colX(i) / W) * 100}%` }} className={v !== 0 ? styles.valOn : ""}>
                {db(v)}
              </span>
            ))}
          </div>
          <div className={styles.plot}>
          <svg
            ref={graph}
            className={styles.graph}
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
          >
            <defs>
              <linearGradient id="eqFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.55" />
                <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.04" />
              </linearGradient>
              <linearGradient id="eqLine" x1="0" y1="0" x2="1" y2="0">
                <stop offset="0%" stopColor="var(--primary)" />
                <stop offset="100%" stopColor="var(--accent, var(--primary))" />
              </linearGradient>
            </defs>
            {[MAX, 6, 0, -6, MIN].map((g) => (
              <line key={g} x1="0" x2={W} y1={valY(g)} y2={valY(g)} className={g === 0 ? styles.zero : styles.grid} />
            ))}
            <path d={area} fill="url(#eqFill)" />
            <path d={curve} className={styles.curve} stroke="url(#eqLine)" />
            {eqBands.map((f, i) => (
              <g key={f}>
                <line x1={colX(i)} x2={colX(i)} y1={PADY} y2={H - PADY} className={styles.track} />
                <line x1={colX(i)} x2={colX(i)} y1={zeroY} y2={pts[i].y} className={styles.fill} />
              </g>
            ))}
          </svg>
          {/* Asas: elementos HTML para que se vean redondos aunque la gráfica se estire. */}
          {shown.map((v, i) => (
            <span
              key={eqBands[i]}
              role="slider"
              tabIndex={0}
              aria-label={`${hz(eqBands[i])} Hz`}
              aria-valuemin={MIN}
              aria-valuemax={MAX}
              aria-valuenow={v}
              aria-valuetext={`${db(v)} dB`}
              onKeyDown={onKey(i)}
              className={styles.thumb}
              style={{ left: `${(colX(i) / W) * 100}%`, top: `${(valY(v) / H) * 100}%` }}
            />
          ))}
          </div>
          <div className={styles.freqs}>
            {eqBands.map((f, i) => (
              <span key={f} style={{ left: `${(colX(i) / W) * 100}%` }}>
                {hz(f)}
              </span>
            ))}
          </div>
        </div>

        <div className={styles.section}>
          <span className={styles.label}>Predeterminados</span>
          <div className={styles.presets}>
            {!preset && <span className={`${styles.chip} ${styles.chipOn}`}>Personalizado</span>}
            {EQ_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                className={`${styles.chip} ${preset === p.label ? styles.chipOn : ""}`}
                onClick={() => applyPreset(p.gains)}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        <div className={styles.section}>
          <button type="button" className={styles.toneHead} aria-expanded={toneOpen} onClick={() => setToneOpen((o) => !o)}>
            <span>Graves y agudos</span>
            <small>
              Graves {db(shownTone.bass)} · Medios {db(shownTone.mid)} · Agudos {db(shownTone.treble)}
            </small>
            <ChevronDown size={18} className={styles.chev} />
          </button>
          {toneOpen && (
            <div className={`${styles.knobs} ${enabled ? "" : styles.dim}`}>
              <Knob label="Graves" value={shownTone.bass} onChange={(v) => (off ? undefined : player.setTone({ bass: v }))} />
              <Knob label="Medios" value={shownTone.mid} onChange={(v) => (off ? undefined : player.setTone({ mid: v }))} />
              <Knob label="Agudos" value={shownTone.treble} onChange={(v) => (off ? undefined : player.setTone({ treble: v }))} />
            </div>
          )}
        </div>

        <button type="button" className={styles.reset} onClick={reset}>
          <RotateCcw size={14} /> Restablecer todo
        </button>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
};
