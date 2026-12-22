// Sello «JJ Studio»: el monograma JJ se convierte en Chispa, la estrellita con audífonos.
// Es el mismo archivo en todas las apps de JJ Studio (con JJStudio.css): para una app nueva, cópialos tal cual.
//  - <JJStudioIntro>: pantalla de presentación al abrir la app (unos 3 s; un toque la salta).
//  - <JJStudioCard>: tarjeta «Hecho por JJ Studio» para la ventana «Acerca de» (tócala para repetir).
import { useEffect, useId, useRef, useState } from "react";
import "@fontsource/baloo-2/latin-800.css";
import "./JJStudio.css";

/** Colores «Noche y oro». */
const C = { mono: ["#3b2a7a", "#12224f"], cinta: ["#12224f", "#3b2a7a"], linea: "#12224f", oro: "#ffc21a" };

/** El sello. mode="intro": hace la transición una vez y se queda en el final. mode="still": ya en el final. */
export function JJStudioSeal({ mode, className = "" }: { mode: "intro" | "still"; className?: string }) {
  const u = useId().replace(/[^a-zA-Z0-9]/g, "");
  const id = (n: string) => `jjs${u}${n}`;
  return (
    <svg className={`jjs-seal jjs-${mode} ${className}`} viewBox="0 0 200 200" role="img" aria-label="JJ Studio">
      <defs>
        <linearGradient id={id("m")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={C.mono[0]} /><stop offset="1" stopColor={C.mono[1]} />
        </linearGradient>
        <linearGradient id={id("c")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={C.cinta[0]} /><stop offset="1" stopColor={C.cinta[1]} />
        </linearGradient>
        <linearGradient id={id("b")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffd84d" /><stop offset="1" stopColor="#ffb000" />
        </linearGradient>
      </defs>
      <rect className="jjs-fondo" x="14" y="14" width="172" height="172" rx="52" fill={`url(#${id("m")})`} stroke={C.oro} strokeOpacity=".55" strokeWidth="3" />
      <g className="jjs-chispa">
        <path d="M100 14 l22 46 50 7 -36 35 9 50 -45 -24 -45 24 9 -50 -36 -35 50 -7z" fill={`url(#${id("b")})`} stroke="#e59a00" strokeWidth="6" strokeLinejoin="round" />
        <path d="M44 94 q0 -62 56 -62 q56 0 56 62" fill="none" stroke={C.linea} strokeWidth="8" strokeLinecap="round" />
        <ellipse cx="86" cy="96" rx="7" ry="10" fill={C.linea} /><ellipse cx="114" cy="96" rx="7" ry="10" fill={C.linea} />
        <circle cx="88" cy="92" r="2.6" fill="#fff" /><circle cx="116" cy="92" r="2.6" fill="#fff" />
        <circle cx="74" cy="112" r="7" fill="#ff7aa8" opacity=".7" /><circle cx="126" cy="112" r="7" fill="#ff7aa8" opacity=".7" />
        <path d="M90 114 q10 10 20 0" fill="none" stroke={C.linea} strokeWidth="5" strokeLinecap="round" />
      </g>
      <rect className="jjs-copa" x="24" y="78" width="36" height="48" rx="14" fill={`url(#${id("m")})`} stroke={C.oro} strokeWidth="4" />
      <rect className="jjs-copa" x="140" y="78" width="36" height="48" rx="14" fill={`url(#${id("m")})`} stroke={C.oro} strokeWidth="4" />
      <path className="jjs-sonrisa" d="M58 150 q42 22 84 0" fill="none" stroke={C.oro} strokeWidth="7" strokeLinecap="round" />
      <text className="jjs-j jjs-jI" x="78" y="140" textAnchor="middle" fill={C.oro}>J</text>
      <text className="jjs-j jjs-jD" x="116" y="140" textAnchor="middle" fill={C.oro}>J</text>
      <path className="jjs-brillo" d="M150 38 l6 15 15 6 -15 6 -6 15 -6 -15 -15 -6 15 -6z" fill={C.oro} stroke="#fff" strokeWidth="3" strokeLinejoin="round" />
      <g className="jjs-cinta">
        <path d="M16 163 h168 l-11 14 11 14 h-168 l11 -14z" fill={`url(#${id("c")})`} stroke={C.oro} strokeOpacity=".6" strokeWidth="1.5" />
        <text x="100" y="184" textAnchor="middle" fill={C.oro} fontSize="18" letterSpacing=".5">JJ Studio</text>
      </g>
    </svg>
  );
}

/** Cielo de noche con estrellitas que titilan, detrás del sello. */
function Sky() {
  return (
    <svg className="jjs-sky" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      {STARS.map(([x, y, r, d], i) => (
        <circle key={i} cx={x} cy={y} r={r} style={{ animationDelay: `${d}s` }} />
      ))}
    </svg>
  );
}
const STARS: [number, number, number, number][] = [
  [8, 12, 0.5, 0], [22, 30, 0.35, 0.8], [35, 8, 0.4, 1.6], [62, 14, 0.55, 0.4], [80, 26, 0.35, 1.2], [92, 9, 0.45, 2],
  [12, 70, 0.4, 1.4], [26, 88, 0.5, 0.2], [74, 80, 0.4, 1.8], [90, 64, 0.5, 0.6], [55, 92, 0.35, 1], [45, 22, 0.3, 2.2],
];

const reduced = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Presentación al abrir la app. Llama a onDone al terminar (o al tocarla). */
export function JJStudioIntro({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const done = useRef(false);
  const finish = useRef(onDone);
  finish.current = onDone;
  const leave = () => {
    if (done.current) return;
    done.current = true;
    setLeaving(true);
    window.setTimeout(() => finish.current(), 420);
  };
  useEffect(() => {
    const t = window.setTimeout(leave, reduced() ? 1300 : 3100);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className={`jjs-splash${leaving ? " jjs-leaving" : ""}`} onClick={leave} role="presentation">
      <Sky />
      <div className="jjs-glow" aria-hidden="true" />
      <JJStudioSeal mode={reduced() ? "still" : "intro"} className="jjs-splash-seal" />
    </div>
  );
}

/** Tarjeta para «Acerca de»: el sello quieto (Chispa da saltitos). Al tocarla se repite la transición. */
export function JJStudioCard({ appName }: { appName: string }) {
  const [n, setN] = useState(0);
  return (
    <button type="button" className="jjs-card" onClick={() => setN((k) => k + 1)} aria-label={`${appName} está hecha por JJ Studio. Toca para ver la animación.`}>
      <Sky />
      <div className="jjs-glow" aria-hidden="true" />
      <JJStudioSeal key={n} mode={n === 0 || reduced() ? "still" : "intro"} className="jjs-card-seal" />
      <span className="jjs-card-text">
        <strong>Hecho con cariño por JJ Studio</strong>
        <span>{appName} es una app de JJ Studio.</span>
      </span>
    </button>
  );
}
