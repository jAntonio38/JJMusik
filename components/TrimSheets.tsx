// «Quitar lo que sobra»: la IA propone los cortes, el usuario los escucha, los ajusta y decide.
// No toca el archivo: JJMusik solo se salta esas partes, y se puede deshacer siempre.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Ear, Globe, Loader2, Pause, Pencil, Play, Plus, RotateCcw, Scissors, Sparkles, Square, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { LEVEL_STEP, type Cut, type CutKind } from "../helpers/introScan";
import { UNKNOWN } from "../helpers/nameFix";
import { lookupSong } from "../helpers/songLookup";
import { fromYoutube, markHeard, onTrimRequest } from "../helpers/trimRequests";
import { cleanTrim, trimOf, type Trim } from "../helpers/trims";
import { toast } from "../helpers/toast";
import { onBackButton } from "../app/nativeShell";
import { holdScreen } from "../app/widget";
import { judgeWith, readableUrl, releaseIa, scanTrack } from "../app/soundIa";
import type { Player, Track } from "../helpers/usePlayer";
import styles from "./TrimSheets.module.css";

export interface Piece extends Omit<Cut, "kind"> {
  key: number;
  kind: CutKind | "mano";
  on: boolean;
}
let keys = 0;
const toPiece = (c: Cut): Piece => ({ ...c, key: ++keys, on: c.sure });

const KIND: Record<Piece["kind"], string> = {
  voz: "Gente hablando",
  ruido: "Ruidos, no música",
  silencio: "Silencio",
  duracion: "Quizá una intro con música",
  mano: "Marcada por ti",
};
const WHERE: Record<Cut["where"], string> = { inicio: "Al principio", medio: "En medio", final: "Al final" };

/** Lo que ya estaba recortado, para volver a ajustarlo. */
function fromTrim(t: Trim, duration: number): Piece[] {
  const make = (from: number, to: number, where: Cut["where"]): Piece => ({ from, to, where, kind: "mano", sure: true, on: true, key: ++keys });
  return [
    ...(t.from > 0.05 ? [make(0, t.from, "inicio")] : []),
    ...(t.skip ?? []).map(([a, b]) => make(a, b, "medio")),
    ...(t.to !== undefined && t.to < duration ? [make(t.to, duration, "final")] : []),
  ];
}
function toTrim(list: Piece[]): Trim | null {
  const on = list.filter((p) => p.on);
  return cleanTrim({
    from: Math.max(0, ...on.filter((p) => p.where === "inicio").map((p) => p.to)),
    to: Math.min(Infinity, ...on.filter((p) => p.where === "final").map((p) => p.from)),
    skip: on.filter((p) => p.where === "medio").map((p) => [p.from, p.to]),
  });
}
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const secs = (x: number) => (x < 60 ? `${x < 9.95 ? x.toFixed(1).replace(".", ",") : Math.round(x)} s` : fmtTime(x));
const exact = (x: number) => `${fmtTime(x)},${Math.floor((x * 10) % 10)}`;

export const TrimSheets = ({ player }: { player: Player }) => {
  const [open, setOpen] = useState(false);
  const [ids, setIds] = useState<string[] | null>(null);
  useEffect(
    () =>
      onTrimRequest((r) => {
        setIds(r.ids);
        setOpen(true);
      }),
    [],
  );
  useEffect(() => (open ? onBackButton(() => setOpen(false)) : undefined), [open]);
  // Al cerrar, la IA suelta su memoria (después de que la hoja se despida).
  useEffect(() => {
    if (!open) return;
    return () => void window.setTimeout(releaseIa, 400);
  }, [open]);
  const track = ids?.length === 1 ? player.tracks.find((t) => t.id === ids[0]) : undefined;
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" hideClose className={styles.sheet}>
        {track ? (
          <TrimForm key={track.id} track={track} player={player} onDone={() => setOpen(false)} />
        ) : (
          <TrimList player={player} />
        )}
      </SheetContent>
    </Sheet>
  );
};

const Head = ({ title, sub }: { title: string; sub: string }) => (
  <header className={styles.head}>
    <span className={styles.grab} aria-hidden="true" />
    <div className={styles.headRow}>
      <div>
        <SheetTitle className={styles.title}>{title}</SheetTitle>
        <SheetDescription className={styles.sub}>{sub}</SheetDescription>
      </div>
      <SheetClose className={styles.close} aria-label="Cerrar">
        <X size={18} />
      </SheetClose>
    </div>
  </header>
);

// ---- Escuchar un trozo, aparte del reproductor
function usePreview(track: Track, player: Player) {
  const [now, setNow] = useState<{ key: string; at: number } | null>(null);
  const el = useRef<HTMLAudioElement | null>(null);
  const token = useRef(0);
  const free = useRef<() => void>(() => undefined);
  const playerRef = useRef(player);
  playerRef.current = player;
  const stop = () => {
    token.current++;
    el.current?.pause();
    setNow(null);
  };
  useEffect(
    () => () => {
      token.current++;
      el.current?.pause();
      el.current?.removeAttribute("src");
      free.current();
    },
    [],
  );
  /** Reproduce varios tramos seguidos (con el salto entre ellos se oye cómo quedaría). */
  const play = async (key: string, parts: [number, number][]) => {
    if (now?.key === key) return stop();
    const mine = ++token.current;
    if (playerRef.current.isPlaying) playerRef.current.togglePlay();
    setNow({ key, at: parts[0][0] });
    try {
      if (!el.current) {
        const { url, done } = await readableUrl(track);
        free.current = done;
        if (mine !== token.current) return;
        el.current = new Audio(url);
        el.current.preload = "auto";
      }
      const a = el.current;
      let i = 0;
      a.currentTime = parts[0][0];
      await a.play();
      const tick = () => {
        if (mine !== token.current) return;
        if (!a.seeking && (a.currentTime >= parts[i][1] || a.ended)) {
          if (++i >= parts.length) return stop();
          a.currentTime = parts[i][0];
        }
        setNow({ key, at: a.currentTime });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    } catch {
      if (mine !== token.current) return;
      stop();
      toast.error("No se pudo escuchar ese trozo");
    }
  };
  return { now, play, stop };
}

// ---- Ondas
const color = (el: HTMLElement, name: string) => getComputedStyle(el).getPropertyValue(name).trim();
/** Dibuja el volumen entre dos segundos; lo que se quita va apagado. */
function drawWave(c: HTMLCanvasElement, level: Float32Array | null, a: number, b: number, pieces: Piece[], active: number, head?: number) {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const w = c.clientWidth;
  const h = c.clientHeight;
  if (!w) return;
  c.width = w * dpr;
  c.height = h * dpr;
  const g = c.getContext("2d")!;
  g.scale(dpr, dpr);
  const main = color(c, "--primary");
  const soft = color(c, "--muted-foreground");
  const x = (t: number) => ((t - a) / (b - a)) * w;
  for (const p of pieces) {
    if (p.to < a || p.from > b) continue;
    g.globalAlpha = p.on ? (p.key === active ? 0.26 : 0.16) : 0.07;
    g.fillStyle = p.on ? main : soft;
    g.beginPath();
    g.roundRect(Math.max(-8, x(p.from)), 0, Math.min(w + 8, x(p.to)) - Math.max(-8, x(p.from)), h, 6);
    g.fill();
  }
  const step = 3;
  let loud = -60;
  if (level) for (const v of level) if (v > loud) loud = v;
  for (let px = 0; px < w; px += step) {
    const t = a + (px / w) * (b - a);
    let v = -100;
    if (level) {
      const i0 = Math.floor(t / LEVEL_STEP);
      const i1 = Math.max(i0 + 1, Math.floor((t + ((b - a) * step) / w) / LEVEL_STEP));
      for (let i = i0; i < i1; i++) if (i >= 0 && i < level.length && level[i] > v) v = level[i];
    }
    if (t < 0) continue;
    const size = Math.max(2, Math.min(1, Math.max(0, (v - loud + 42) / 42)) ** 1.5 * (h - 10));
    const cut = pieces.some((p) => p.on && t >= p.from && t < p.to);
    g.globalAlpha = cut ? 0.35 : 0.95;
    g.fillStyle = cut ? soft : main;
    g.beginPath();
    g.roundRect(px, (h - size) / 2, step - 1, size, 1);
    g.fill();
  }
  if (head !== undefined && head >= a && head <= b) {
    g.globalAlpha = 1;
    g.fillStyle = color(c, "--foreground");
    g.fillRect(x(head) - 1, 0, 2, h);
  }
  g.globalAlpha = 1;
}

/** Vista ampliada de un borde: se arrastra la onda y la marca queda fija en el centro. */
const SPAN = 12;
const EdgeZoom = ({ level, pieces, piece, edge, onMove, head }: { level: Float32Array | null; pieces: Piece[]; piece: Piece; edge: "from" | "to"; onMove: (t: number) => void; head?: number }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const t = piece[edge];
  const drag = useRef<{ x: number; t: number } | null>(null);
  useEffect(() => {
    if (ref.current) drawWave(ref.current, level, t - SPAN / 2, t + SPAN / 2, pieces, piece.key, head);
  });
  return (
    <div className={styles.zoom}>
      <canvas
        ref={ref}
        role="slider"
        tabIndex={0}
        aria-label={edge === "to" ? "Dónde termina lo que se quita" : "Dónde empieza lo que se quita"}
        aria-valuenow={Math.round(t * 10) / 10}
        aria-valuetext={exact(t)}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, t };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (drag.current) onMove(drag.current.t - ((e.clientX - drag.current.x) / e.currentTarget.clientWidth) * SPAN);
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onKeyDown={(e) => {
          const d = e.key === "ArrowLeft" ? -0.1 : e.key === "ArrowRight" ? 0.1 : 0;
          if (d) {
            e.preventDefault();
            onMove(t + d);
          }
        }}
      />
      <span className={styles.needle} aria-hidden="true" />
    </div>
  );
};

type State = { step: "listening"; p: number } | { step: "ready" } | { step: "failed"; why: string };

const TrimForm = ({ track, player, onDone, onApplied, start }: { track: Track; player: Player; onDone: () => void; onApplied?: () => void; start?: { pieces: Piece[]; level: Float32Array; duration: number } }) => {
  const saved = trimOf(track.id);
  const [state, setState] = useState<State>(start ? { step: "ready" } : { step: "listening", p: 0 });
  const [duration, setDuration] = useState(start?.duration || track.meta.duration);
  const [level, setLevel] = useState<Float32Array | null>(start?.level ?? null);
  const [pieces, setPieces] = useState<Piece[]>(() => start?.pieces ?? (saved ? fromTrim(saved, track.meta.duration) : []));
  const [active, setActive] = useState<number>(start?.pieces[0]?.key ?? 0);
  const [edge, setEdge] = useState<"from" | "to">("to");
  const [official, setOfficial] = useState<{ step: "idle" | "busy" | "none" | "error" } | { step: "found"; secs: number }>({ step: "idle" });
  const scan = useRef<number | null>(null);
  const preview = usePreview(track, player);
  const wave = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (start) return;
    const ctrl = new AbortController();
    scanTrack(track, (p) => setState({ step: "listening", p }), ctrl.signal)
      .then((r) => {
        if (ctrl.signal.aborted) return;
        scan.current = r.id;
        setLevel(r.level);
        setDuration(r.duration);
        setState({ step: "ready" });
        markHeard([track.id]);
        setPieces((mine) => {
          // Lo que ya estaba recortado se respeta; lo nuevo solo se sugiere.
          const fresh = r.cuts.map(toPiece).filter((c) => !mine.some((m) => m.where === c.where && m.from < c.to && c.from < m.to));
          if (mine.length) for (const f of fresh) f.on = false;
          const all = [...mine.map((m) => (m.where === "final" ? { ...m, to: r.duration } : m)), ...fresh].sort((a, b) => a.from - b.from);
          setActive((k) => k || (all[0]?.key ?? 0));
          return all;
        });
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) setState({ step: "failed", why: e instanceof Error ? e.message : "" });
      });
    return () => ctrl.abort();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const piece = pieces.find((p) => p.key === active);
  const side: "from" | "to" = !piece ? "to" : piece.where === "inicio" ? "to" : piece.where === "final" ? "from" : edge;
  useEffect(() => {
    if (wave.current) drawWave(wave.current, level, 0, duration, pieces, active, preview.now?.at);
  });

  const patch = (key: number, p: Partial<Piece>) => setPieces((l) => l.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const move = (key: number, which: "from" | "to", t: number) =>
    setPieces((l) =>
      l.map((x) => {
        if (x.key !== key) return x;
        const v = which === "to" ? Math.max(x.from + 0.3, Math.min(duration - 5, t)) : Math.max(x.where === "final" ? 5 : 0, Math.min(x.to - 0.3, t));
        return { ...x, [which]: Math.round(v * 100) / 100, on: true };
      }),
    );
  const add = (where: Cut["where"]) => {
    const [from, to] = where === "inicio" ? [0, Math.min(5, duration / 4)] : where === "final" ? [Math.max(duration * 0.75, duration - 5), duration] : [duration / 2 - 3, duration / 2 + 3];
    const p: Piece = { key: ++keys, from, to, where, kind: "mano", sure: true, on: true };
    setPieces((l) => [...l, p].sort((a, b) => a.from - b.from));
    setActive(p.key);
  };

  const compare = async () => {
    setOfficial({ step: "busy" });
    try {
      const m = await lookupSong(track.meta.title, track.meta.artist, track.meta.duration);
      if (!m?.secs) return setOfficial({ step: "none" });
      setOfficial({ step: "found", secs: m.secs });
      const cuts = scan.current === null ? null : await judgeWith(scan.current, m.secs);
      if (cuts)
        setPieces((l) => {
          const mine = l.filter((p) => p.kind === "mano");
          const all = [...mine, ...cuts.map(toPiece).filter((c) => !mine.some((x) => x.where === c.where && x.from < c.to && c.from < x.to))].sort((a, b) => a.from - b.from);
          setActive(all[0]?.key ?? 0);
          return all;
        });
    } catch {
      setOfficial({ step: "error" });
    }
  };

  const trim = toTrim(pieces);
  const gone = pieces.filter((p) => p.on).reduce((s, p) => s + p.to - p.from, 0);
  const apply = () => {
    preview.stop();
    const ok = player.applyTrims([[track.id, trim]]);
    if (!ok) toast.error("No hay espacio para guardar el cambio");
    else toast.success(trim ? "Listo: JJMusik se saltará esas partes" : "La canción volvió a sonar completa", { duration: 2200 });
    (onApplied ?? onDone)();
  };

  return (
    <div className={styles.form}>
      <Head title="Quitar lo que sobra" sub={`${track.meta.title}${track.meta.artist === UNKNOWN ? "" : ` · ${track.meta.artist}`}`} />
      <div className={styles.body}>
        {state.step === "listening" && (
          <div className={styles.listening} role="status">
            <Ear size={22} />
            <div>
              <strong>Escuchando la canción…</strong>
              <span>Se hace en tu teléfono, sin internet</span>
              <i style={{ "--p": state.p } as React.CSSProperties} />
            </div>
          </div>
        )}
        {state.step === "failed" && (
          <p className={styles.warn}>
            La IA no pudo escuchar esta canción{state.why ? ` (${state.why})` : ""}. Puedes marcar las partes tú.
          </p>
        )}
        {state.step !== "listening" && (
          <>
            <canvas
              ref={wave}
              className={styles.wave}
              aria-hidden="true"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                const t = ((e.clientX - r.left) / r.width) * duration;
                const near = pieces.map((p) => ({ p, d: t < p.from ? p.from - t : t > p.to ? t - p.to : 0 })).sort((a, b) => a.d - b.d)[0];
                if (near && near.d < duration * 0.06) setActive(near.p.key);
              }}
            />
            <p className={styles.result} role="status">
              {pieces.length === 0 ? (
                <>
                  <Sparkles size={17} /> No encontré nada que sobre. {state.step === "ready" && "Suena a canción de principio a fin."}
                </>
              ) : gone > 0 ? (
                <>
                  <Scissors size={17} /> Quedaría de {fmtTime(Math.max(0, duration - gone))}, sin {secs(gone)} que sobran
                </>
              ) : (
                <>
                  <Sparkles size={17} /> Hay partes dudosas: escúchalas y decide
                </>
              )}
            </p>
            <ul className={styles.pieces}>
              {pieces.map((p) => {
                const mine = p.key === active;
                const k = `${p.key}`;
                return (
                  <li key={p.key} className={`${styles.piece} ${mine ? styles.mine : ""}`}>
                    <div className={styles.pieceTop}>
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={p.on}
                        aria-label={`Quitar esta parte: ${WHERE[p.where].toLowerCase()}`}
                        className={`${styles.check} ${p.on ? styles.checkOn : ""}`}
                        onClick={() => patch(p.key, { on: !p.on })}
                      >
                        {p.on && <Check size={16} strokeWidth={3} />}
                      </button>
                      <button type="button" className={styles.pieceText} aria-expanded={mine} onClick={() => setActive(mine ? 0 : p.key)}>
                        <strong>
                          {WHERE[p.where]} · {secs(p.to - p.from)}
                        </strong>
                        <span>
                          {KIND[p.kind]}
                          {!p.sure && p.kind !== "duracion" ? " (no es seguro)" : ""}
                        </span>
                      </button>
                      <button
                        type="button"
                        className={styles.hear}
                        aria-label={preview.now?.key === k ? "Parar" : "Oír lo que se quita"}
                        onClick={() => void preview.play(k, [[p.from, Math.min(p.to, p.from + 20)]])}
                      >
                        {preview.now?.key === k ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
                      </button>
                    </div>
                    {mine && (
                      <div className={styles.adjust}>
                        {p.where === "medio" && (
                          <div className={styles.sides}>
                            {(["from", "to"] as const).map((s) => (
                              <button key={s} type="button" aria-pressed={side === s} onClick={() => setEdge(s)}>
                                {s === "from" ? "Dónde empieza" : "Dónde termina"}
                              </button>
                            ))}
                          </div>
                        )}
                        <EdgeZoom level={level} pieces={pieces} piece={p} edge={side} onMove={(t) => move(p.key, side, t)} head={preview.now?.at} />
                        <div className={styles.fine}>
                          {[-1, -0.1].map((d) => (
                            <button key={d} type="button" onClick={() => move(p.key, side, p[side] + d)} aria-label={`${-d} segundos antes`}>
                              −{String(-d).replace(".", ",")}
                            </button>
                          ))}
                          <output>{exact(p[side])}</output>
                          {[0.1, 1].map((d) => (
                            <button key={d} type="button" onClick={() => move(p.key, side, p[side] + d)} aria-label={`${d} segundos después`}>
                              +{String(d).replace(".", ",")}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          className={styles.wide}
                          onClick={() =>
                            void preview.play(
                              `${k}r`,
                              p.where === "inicio"
                                ? [[p.to, p.to + 7]]
                                : p.where === "final"
                                  ? [[Math.max(0, p.from - 6), p.from]]
                                  : [
                                      [Math.max(0, p.from - 4), p.from],
                                      [p.to, p.to + 4],
                                    ],
                            )
                          }
                        >
                          {preview.now?.key === `${k}r` ? <Pause size={16} fill="currentColor" /> : <Ear size={16} />}
                          {preview.now?.key === `${k}r` ? "Parar" : p.where === "inicio" ? "Oír cómo empezaría" : p.where === "final" ? "Oír cómo terminaría" : "Oír cómo quedaría"}
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className={styles.tools}>
              {!pieces.some((p) => p.where === "inicio") && (
                <button type="button" onClick={() => add("inicio")}>
                  <Plus size={14} /> Al principio
                </button>
              )}
              <button type="button" onClick={() => add("medio")}>
                <Plus size={14} /> En medio
              </button>
              {!pieces.some((p) => p.where === "final") && (
                <button type="button" onClick={() => add("final")}>
                  <Plus size={14} /> Al final
                </button>
              )}
            </div>
            {state.step === "ready" && !start && (
              <div className={styles.compare}>
                {official.step === "found" ? (
                  <p className={styles.note}>
                    La original dura {fmtTime(official.secs)} y esta {fmtTime(duration)}
                    {duration - official.secs > 2 ? `: le sobran unos ${secs(duration - official.secs)}.` : ": casi lo mismo, así que quizá no le sobre nada."}
                  </p>
                ) : (
                  <button type="button" className={styles.wide} disabled={official.step === "busy"} onClick={() => void compare()}>
                    {official.step === "busy" ? <Loader2 size={16} className={styles.spin} /> : <Globe size={16} />}
                    {official.step === "none" ? "No apareció la original" : official.step === "error" ? "Sin conexión: tocar para reintentar" : "Comparar con la canción original"}
                  </button>
                )}
                {official.step !== "found" && <p className={styles.note}>Pregunta a iTunes y MusicBrainz cuánto dura. Solo se envían el título y el artista.</p>}
              </div>
            )}
          </>
        )}
      </div>
      <footer className={styles.foot}>
        {saved && (
          <button
            type="button"
            className={styles.wide}
            onClick={() => {
              preview.stop();
              player.applyTrims([[track.id, null]]);
              toast.success("La canción volvió a sonar completa", { duration: 2200 });
              (onApplied ?? onDone)();
            }}
          >
            <RotateCcw size={16} /> Volver a la canción completa
          </button>
        )}
        <button type="button" className={styles.main} disabled={state.step === "listening" || (!trim && !saved)} onClick={apply}>
          <Check size={18} /> {trim ? "Quitar lo marcado" : "Guardar"}
        </button>
        <p className={styles.note}>El archivo no se modifica: JJMusik solo se salta esas partes.</p>
      </footer>
    </div>
  );
};

// ---- Varias canciones
interface Found {
  track: Track;
  pieces: Piece[];
  level: Float32Array;
  duration: number;
  on: boolean;
}

const TrimList = ({ player }: { player: Player }) => {
  const list = useMemo(() => fromYoutube(player.tracks), [player.tracks]);
  const [run, setRun] = useState<{ i: number; p: number; total: number; title: string } | null>(null);
  const [found, setFound] = useState<Found[]>([]);
  const [heard, setHeard] = useState<{ ok: number; bad: number } | null>(null);
  const [edit, setEdit] = useState<Found | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => () => ctrl.current?.abort(), []);
  const listening = !!run;
  useEffect(() => (listening ? holdScreen() : undefined), [listening]);

  const start = async () => {
    const c = new AbortController();
    ctrl.current = c;
    const todo = list;
    let ok = 0;
    let bad = 0;
    for (let i = 0; i < todo.length && !c.signal.aborted; i++) {
      const t = todo[i];
      setRun({ i, p: 0, total: todo.length, title: t.meta.title });
      try {
        const r = await scanTrack(t, (p) => setRun({ i, p, total: todo.length, title: t.meta.title }), c.signal);
        ok++;
        const pieces = r.cuts.map(toPiece);
        // En la lista solo entra lo claro: las dudas se ven canción por canción.
        if (pieces.some((p) => p.on)) setFound((l) => [...l, { track: t, pieces, level: r.level, duration: r.duration, on: true }]);
        else markHeard([t.id]);
      } catch {
        if (c.signal.aborted) break;
        bad++;
        markHeard([t.id]);
      }
      setHeard({ ok, bad });
    }
    if (ctrl.current === c) setRun(null);
  };

  if (edit)
    return (
      <TrimForm
        key={edit.track.id}
        track={edit.track}
        player={player}
        start={edit}
        onDone={() => setEdit(null)}
        onApplied={() => {
          markHeard([edit.track.id]);
          setFound((l) => l.filter((x) => x !== edit));
          setEdit(null);
        }}
      />
    );

  const chosen = found.filter((f) => f.on);
  return (
    <div className={styles.form}>
      <Head title="Quitar intros" sub="Canciones que parecen de YouTube" />
      <div className={styles.body}>
        {run ? (
          <div className={styles.listening} role="status">
            <Ear size={22} />
            <div>
              <strong>
                Escuchando {run.i + 1} de {run.total}
              </strong>
              <span>{run.title}</span>
              <i style={{ "--p": (run.i + run.p) / run.total } as React.CSSProperties} />
            </div>
            <button type="button" className={styles.hear} aria-label="Parar" onClick={() => { ctrl.current?.abort(); setRun(null); }}>
              <Square size={14} fill="currentColor" />
            </button>
          </div>
        ) : list.length > 0 && !heard ? (
          <>
            <p className={styles.lead}>
              La IA escucha {list.length === 1 ? "1 canción" : `${list.length} canciones`} y te enseña cuáles traen gente hablando, ruidos o silencio al principio o al final.
            </p>
            <button type="button" className={styles.wide} onClick={() => void start()}>
              <Ear size={17} /> Empezar a escuchar
            </button>
            <p className={styles.note}>Tarda unos segundos por canción. Deja esta pantalla abierta; puedes parar cuando quieras y seguir otro día.</p>
          </>
        ) : null}
        {heard && !run && (
          <p className={styles.result}>
            <Sparkles size={17} />
            {found.length === 0 ? "Listo: no hay nada claro que quitar" : `${found.length} ${found.length === 1 ? "canción con algo" : "canciones con algo"} que sobra`}
            {heard.bad > 0 ? ` (${heard.bad} no se ${heard.bad === 1 ? "pudo" : "pudieron"} escuchar)` : ""}
          </p>
        )}
        {list.length === 0 && !heard && (
          <div className={styles.none}>
            <Sparkles size={26} />
            <p>No hay canciones de YouTube por revisar.</p>
            <small>Para revisar cualquiera, mantenla presionada y elige «Quitar lo que sobra».</small>
          </div>
        )}
        <ul className={styles.pieces}>
          {found.map((f) => (
            <li key={f.track.id} className={styles.piece}>
              <div className={styles.pieceTop}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={f.on}
                  aria-label={`Recortar ${f.track.meta.title}`}
                  className={`${styles.check} ${f.on ? styles.checkOn : ""}`}
                  onClick={() => setFound((l) => l.map((x) => (x === f ? { ...x, on: !x.on } : x)))}
                >
                  {f.on && <Check size={16} strokeWidth={3} />}
                </button>
                <div className={styles.pieceText}>
                  <strong>{f.track.meta.title}</strong>
                  <span>
                    {f.pieces
                      .filter((p) => p.on)
                      .map((p) => `${WHERE[p.where]}: ${secs(p.to - p.from)}, ${KIND[p.kind].toLowerCase()}`)
                      .join(" · ")}
                  </span>
                </div>
                <button type="button" className={styles.hear} aria-label={`Escuchar y ajustar ${f.track.meta.title}`} disabled={!!run} onClick={() => setEdit(f)}>
                  <Pencil size={16} />
                </button>
              </div>
            </li>
          ))}
        </ul>
      </div>
      {found.length > 0 && (
        <footer className={styles.foot}>
          <button
            type="button"
            className={styles.main}
            disabled={!!run || chosen.length === 0}
            onClick={() => {
              const ok = player.applyTrims(chosen.map((f) => [f.track.id, toTrim(f.pieces)]));
              markHeard(found.map((f) => f.track.id));
              setFound([]);
              setHeard(null);
              if (ok) toast.success(chosen.length === 1 ? "1 canción recortada" : `${chosen.length} canciones recortadas`, { duration: 2200 });
              else toast.error("No hay espacio para guardar los cambios");
            }}
          >
            <Check size={18} /> Quitar en {chosen.length} {chosen.length === 1 ? "canción" : "canciones"}
          </button>
          <p className={styles.note}>Toca el lápiz para oír y ajustar cada una. Los archivos no se modifican.</p>
        </footer>
      )}
    </div>
  );
};
