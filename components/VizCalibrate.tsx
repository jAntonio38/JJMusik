import { useEffect, useRef, useState } from "react";
import { Bluetooth, Check, Headphones, RotateCcw, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { MAX_LATENCY_MS, autoLatencyMs, setVizOffset } from "../helpers/vizSync";
import styles from "./VizCalibrate.module.css";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  ctx: BaseAudioContext | null;
  bluetooth: boolean;
  /** Pausa la música mientras se calibra; devuelve si estaba sonando. */
  pauseMusic: () => boolean;
  resumeMusic: () => void;
  onSaved: () => void;
}

/** Un clic por segundo: así no hay duda de a cuál clic corresponde cada toque. */
const INTERVAL = 1;
const WARMUP = 2;
const NEEDED = 8;

type Phase = { s: "intro" } | { s: "run" } | { s: "done"; ms: number } | { s: "bad" };

/**
 * Calibrar la sincronía: suena un clic por la misma salida que la música (Bluetooth
 * incluido) y la persona toca al ritmo. La diferencia entre el clic y el toque es lo
 * que tarda el sonido en llegar a sus oídos.
 */
export const VizCalibrate = ({ open, onOpenChange, ctx, bluetooth, pauseMusic, resumeMusic, onSaved }: Props) => {
  const [phase, setPhase] = useState<Phase>({ s: "intro" });
  const [hits, setHits] = useState(0);
  const [ripple, setRipple] = useState(0);
  const clicks = useRef<number[]>([]);
  const deltas = useRef<number[]>([]);
  const taps = useRef(0);
  const timer = useRef(0);
  const wasPlaying = useRef(false);
  const nodes = useRef<AudioScheduledSourceNode[]>([]);

  const stopClicks = () => {
    window.clearInterval(timer.current);
    timer.current = 0;
    for (const n of nodes.current) {
      try {
        n.stop();
      } catch {
        // ya terminó
      }
    }
    nodes.current = [];
  };

  useEffect(() => {
    if (open) {
      setPhase({ s: "intro" });
      setHits(0);
      return;
    }
    stopClicks();
    if (wasPlaying.current) {
      wasPlaying.current = false;
      resumeMusic();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => stopClicks(), []);

  const start = async () => {
    const ac = ctx as AudioContext | null;
    if (!ac) return;
    if (!wasPlaying.current) wasPlaying.current = pauseMusic();
    try {
      if (ac.state !== "running") await ac.resume();
    } catch {
      // se intenta igual
    }
    clicks.current = [];
    deltas.current = [];
    taps.current = 0;
    setHits(0);
    setPhase({ s: "run" });
    let next = ac.currentTime + 0.6;
    const schedule = () => {
      // Se programan con antelación los clics del próximo segundo y medio.
      while (next < ac.currentTime + 1.5) {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.frequency.value = 1500;
        g.gain.setValueAtTime(0, next);
        g.gain.linearRampToValueAtTime(0.5, next + 0.002);
        g.gain.exponentialRampToValueAtTime(0.001, next + 0.05);
        osc.connect(g).connect(ac.destination);
        osc.start(next);
        osc.stop(next + 0.06);
        nodes.current.push(osc);
        if (nodes.current.length > 8) nodes.current.shift();
        // Momento en que el clic pasa por el analizador, en el reloj de la página.
        clicks.current.push(performance.now() + (next - ac.currentTime) * 1000);
        if (clicks.current.length > 40) clicks.current.shift();
        next += INTERVAL;
      }
    };
    schedule();
    timer.current = window.setInterval(schedule, 250);
  };

  const finish = () => {
    stopClicks();
    const d = [...deltas.current].sort((a, b) => a - b);
    const med = d[Math.floor(d.length / 2)];
    const q1 = d[Math.floor(d.length * 0.25)];
    const q3 = d[Math.floor(d.length * 0.75)];
    if (q3 - q1 > 140) {
      setPhase({ s: "bad" });
      return;
    }
    const total = Math.max(0, Math.min(MAX_LATENCY_MS, med));
    setVizOffset(bluetooth, total - autoLatencyMs(ctx, bluetooth));
    onSaved();
    setPhase({ s: "done", ms: Math.round(total) });
  };

  const tap = (e: React.PointerEvent) => {
    if (phase.s !== "run") return;
    const t = e.timeStamp > 0 && Math.abs(e.timeStamp - performance.now()) < 1000 ? e.timeStamp : performance.now();
    setRipple((n) => n + 1);
    taps.current += 1;
    // El clic que corresponde: el que sonó entre 0,2 s después y 0,8 s antes del toque.
    const c = clicks.current.find((x) => t - x >= -200 && t - x < INTERVAL * 1000 - 200);
    if (c === undefined || taps.current <= WARMUP) return;
    deltas.current.push(t - c);
    const n = deltas.current.length;
    setHits(n);
    if (n >= NEEDED) finish();
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" hideClose className={styles.sheet}>
        <span className={styles.grab} aria-hidden="true" />
        <div className={styles.head}>
          <SheetTitle className={styles.title}>Calibrar sincronía</SheetTitle>
          <SheetClose className={styles.close} aria-label="Cerrar">
            <X size={18} />
          </SheetClose>
        </div>
        <SheetDescription className={styles.desc}>
          {bluetooth ? (
            <>
              <Bluetooth size={13} /> Se guarda para tus audífonos Bluetooth.
            </>
          ) : (
            <>
              <Headphones size={13} /> Se guarda para la salida que usas ahora.
            </>
          )}
        </SheetDescription>

        {phase.s === "intro" && (
          <div className={styles.body}>
            <ol className={styles.steps}>
              <li>Conecta los audífonos o la bocina con la que escuchas.</li>
              <li>Va a sonar un clic cada segundo.</li>
              <li>Toca el círculo justo cuando oigas cada clic, unas 10 veces.</li>
            </ol>
            <button type="button" className={styles.primary} onClick={() => void start()} disabled={!ctx}>
              Empezar
            </button>
            {!ctx && <p className={styles.note}>Primero reproduce una canción para activar el sonido.</p>}
          </div>
        )}

        {phase.s === "run" && (
          <div className={styles.body}>
            <button type="button" className={styles.pad} onPointerDown={tap} aria-label="Tocar al oír el clic">
              <span key={ripple} className={styles.ripple} aria-hidden="true" />
              <span className={styles.padText}>Toca al oír el clic</span>
            </button>
            <div className={styles.dots} aria-label={`${hits} de ${NEEDED}`}>
              {Array.from({ length: NEEDED }, (_, i) => (
                <span key={i} className={i < hits ? styles.dotOn : styles.dot} />
              ))}
            </div>
          </div>
        )}

        {phase.s === "done" && (
          <div className={styles.body}>
            <span className={styles.okIcon}>
              <Check size={28} />
            </span>
            <p className={styles.result}>
              El sonido tarda unos <b>{phase.ms} ms</b> en llegarte.
            </p>
            <p className={styles.note}>Listo: las figuras ya van con ese retraso, al golpe de la música.</p>
            <div className={styles.row}>
              <button type="button" className={styles.secondary} onClick={() => void start()}>
                <RotateCcw size={15} /> Repetir
              </button>
              <button type="button" className={styles.primary} onClick={() => onOpenChange(false)}>
                Listo
              </button>
            </div>
          </div>
        )}

        {phase.s === "bad" && (
          <div className={styles.body}>
            <p className={styles.result}>Los toques no coincidieron bien.</p>
            <p className={styles.note}>Intenta tocar siguiendo el ritmo del clic, sin adelantarte. No se cambió nada.</p>
            <button type="button" className={styles.primary} onClick={() => void start()}>
              Intentar otra vez
            </button>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
};
