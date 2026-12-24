// Diagnóstico de cierres en la app de Android.
//
// La app se cierra sola al empezar una canción sin dejar un error normal, así
// que vamos apuntando cada paso (en un archivo del teléfono, al momento) y, al
// abrir la app otra vez, enseñamos qué dice Android del cierre y cuál fue el
// último paso. Además, cada cierre durante la reproducción sube un "modo
// compatible" que apaga por partes lo más delicado:
//   nivel 1: sin el ecualizador/visualizador (Web Audio),
//   nivel 2: además sin los controles nativos de la pantalla de bloqueo.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { toast } from "../helpers/toast";
import { requestReport } from "./report";

interface DiagPlugin {
  log(o: { msg: string }): Promise<void>;
  getReport(): Promise<{ crashed: boolean; exits: string; javaError: string; crumbs: string; device: string }>;
  alert(o: { title: string; message: string; offerBattery?: boolean }): Promise<{ action?: "report" }>;
  battery(): Promise<{ unrestricted: boolean; notifications?: boolean; maker?: string }>;
  allowBackground(): Promise<void>;
  notifications(): Promise<{ granted: boolean }>;
  appSettings(): Promise<void>;
  openUrl(o: { url: string }): Promise<void>;
}

const Diag = registerPlugin<DiagPlugin>("Diag");

/** Abre un enlace en el navegador del teléfono (en la web, en otra pestaña). */
export async function openExternal(url: string) {
  if (Capacitor.isNativePlatform()) {
    try {
      await Diag.openUrl({ url });
      return;
    } catch {
      // versión vieja sin openUrl: se intenta como en la web
    }
  }
  window.open(url, "_blank", "noopener");
}
const native = Capacitor.isNativePlatform();
// v2: el primer cierre era un error de la app (MediaMetadata), no del ecualizador,
// así que se empieza de nuevo en 0.
const LEVEL_KEY = "jjmusik-modo-compatible-v2";
localStorage.removeItem("jjmusik-modo-compatible");

let level = Number(localStorage.getItem(LEVEL_KEY) ?? "0") || 0;

/** Nivel 2: no se usan los controles nativos (pantalla de bloqueo / notificación). */
export const nativeMediaAllowed = () => level < 2;

// Registro de esta sesión, para verlo dentro de la app («Registro de la app» en Acerca de).
const LOG_MAX = 80;
const sessionLog: string[] = [];
let previousLog: string[] = [];
let device = "";
/** Modelo del teléfono, Android y motor de la página. */
export const deviceInfo = () => device || navigator.userAgent;

/** Apunta un paso. En Android se guarda en un archivo al momento, por si la app se cierra justo después. */
export function crumb(msg: string) {
  const d = new Date();
  const hh = (n: number) => String(n).padStart(2, "0");
  sessionLog.push(`${hh(d.getHours())}:${hh(d.getMinutes())}:${hh(d.getSeconds())}  ${msg}`);
  if (sessionLog.length > LOG_MAX) sessionLog.splice(0, sessionLog.length - LOG_MAX);
  if (native) void Diag.log({ msg }).catch(() => undefined);
}

/** Últimos pasos apuntados: los de esta vez y, aparte, los de la vez anterior. */
export function appLog(): { now: string[]; before: string[] } {
  return { now: [...sessionLog], before: [...previousLog] };
}

function disableWebAudio() {
  const w = window as unknown as Record<string, unknown>;
  w.AudioContext = undefined;
  w.webkitAudioContext = undefined;
}

/** Envuelve AudioContext para apuntar cuándo se crea y cuándo se conecta la música. */
function traceWebAudio() {
  const Orig = window.AudioContext;
  if (!Orig) return;
  class Traced extends Orig {
    constructor(opts?: AudioContextOptions) {
      crumb("creando AudioContext");
      super(opts);
      crumb(`AudioContext listo (${this.sampleRate} Hz, ${this.state})`);
    }
    createMediaElementSource(el: HTMLMediaElement) {
      crumb("conectando la canción al ecualizador");
      const node = super.createMediaElementSource(el);
      crumb("ecualizador conectado");
      return node;
    }
  }
  window.AudioContext = Traced;
}

function traceMedia() {
  const watched = new WeakSet<HTMLMediaElement>();
  const kind = (el: HTMLMediaElement) =>
    el.src.startsWith("blob:") || el.src.includes("/_jjmusik_cancion/")
      ? "archivo"
      : el.src.startsWith("http")
        ? "radio"
        : el.src
          ? "otro"
          : "vacío";
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    crumb(`play() ${kind(this)}`);
    if (!watched.has(this)) {
      watched.add(this);
      this.addEventListener("loadedmetadata", () => crumb(`cargada: ${Math.round(this.duration)} s`));
      this.addEventListener("playing", () => {
        crumb("sonando");
        void askBackgroundOnce();
      });
      this.addEventListener("pause", () => crumb("pausa"));
      // Pausas por carga (la música se queda esperando datos): cuándo y cuánto.
      let waitingAt = 0;
      const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
      this.addEventListener("waiting", () => {
        if (!this.paused) waitingAt = performance.now();
      });
      this.addEventListener("playing", () => {
        if (!waitingAt) return;
        const ms = performance.now() - waitingAt;
        waitingAt = 0;
        if (ms > 400) crumb(`esperó datos ${(ms / 1000).toFixed(1)} s en ${mmss(this.currentTime)}`);
      });
      this.addEventListener("error", () => crumb(`error de audio ${this.error?.code ?? "?"}: ${this.error?.message ?? ""}`));
    }
    return play.call(this);
  };
}

export function installDiagnostics() {
  if (!native) return;
  if (level >= 1) disableWebAudio();
  else traceWebAudio();
  traceMedia();
  crumb(`app abierta (modo compatible ${level})`);
  window.addEventListener("error", (e) => crumb(`error JS: ${e.message}`));
  window.addEventListener("unhandledrejection", (e) => crumb(`promesa fallida: ${String(e.reason).slice(0, 120)}`));
  document.addEventListener("visibilitychange", () => crumb(document.hidden ? "app en segundo plano" : "app al frente"));
  void checkLastRun();
}

const LEVEL_TEXT = [
  "",
  "Modo compatible 1: ecualizador y visualizador apagados.",
  "Modo compatible 2: además, sin controles en la pantalla de bloqueo.",
];

async function checkLastRun() {
  let r;
  try {
    r = await Diag.getReport();
  } catch {
    return;
  }
  const lines = (r.crumbs ?? "").trim().split("\n").filter(Boolean);
  previousLog = lines.slice(-40);
  device = r.device ?? "";
  if (!r.crashed) return;

  const last = (a: string, b: string) => {
    for (let i = lines.length - 1; i >= 0; i--) {
      if (lines[i].includes(a)) return a;
      if (lines[i].includes(b)) return b;
    }
    return "";
  };
  const inBackground = last("app en segundo plano", "app al frente") === "app en segundo plano";
  // ¿Se cerró enseguida al salir? Eso es OnePlus cerrándola (Recientes o batería), no un fallo.
  const secs = (hms?: string) => {
    const m = hms?.match(/(\d\d):(\d\d):(\d\d)/);
    return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : NaN;
  };
  const bgLine = [...lines].reverse().find((l) => l.includes("app en segundo plano"));
  const gap = secs(r.exits) - secs(bgLine);
  const quickKill = inBackground && gap >= 0 && gap <= 5;
  const wasPlaying = last("sonando", "pausa") === "sonando";
  const realCrash = r.exits.includes("FALLO") || !!r.javaError;

  // Si no sonaba nada y no hubo fallo, el cierre es normal: Android (o OnePlus al quitarla
  // de «Recientes») cierra las apps en pausa para ahorrar batería. No hace falta avisar.
  if (!wasPlaying && !realCrash) return;

  const before = level;
  // Solo un fallo de verdad con la app delante, durante la reproducción, apaga partes.
  if (realCrash && !inBackground && lines.some((l) => l.includes("play()")) && level < 2) {
    level += 1;
    localStorage.setItem(LEVEL_KEY, String(level));
    if (level === 1) disableWebAudio();
  }

  const message = [
    inBackground && wasPlaying && quickKill
      ? "El teléfono cerró JJMusik justo al salir de ella, mientras sonaba la música. En OnePlus pasa al deslizarla para quitarla de «Recientes», o si no tiene permiso para seguir en segundo plano.\n\nPara que la música siga:\n1. Toca «Permitir segundo plano» aquí abajo.\n2. En «Recientes», toca el menú de JJMusik › «Bloquear», y sal de la app con el botón de inicio, sin deslizarla."
      : inBackground && wasPlaying
        ? "Android cerró JJMusik mientras sonaba la música en segundo plano.\n\nEn OnePlus hacen falta dos cosas:\n1. Toca el botón de abajo y acepta que JJMusik funcione siempre en segundo plano.\n2. En Ajustes del teléfono › Apps › JJMusik › Uso de batería, activa «Permitir actividad en segundo plano» (y, si aparece, «Sin restricciones»).\n\nDeja también activadas las notificaciones de JJMusik: así Android sabe que estás escuchando música."
        : "La última vez JJMusik se cerró sola.",
    "",
    "Qué dice Android:",
    r.exits.trim() || "(sin datos)",
    r.javaError ? `\n${r.javaError.trim()}` : "",
    "",
    "Últimos pasos:",
    lines.slice(-12).join("\n") || "(sin pasos guardados)",
    "",
    r.device,
    "",
    level > before
      ? `${LEVEL_TEXT[level]} Prueba otra vez a reproducir.`
      : level > 0
        ? LEVEL_TEXT[level]
        : "",
    "Toca «Reportar» para enviarlo y que se pueda arreglar.",
  ]
    .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
    .join("\n");

  crumb(`informe mostrado (modo ${before} → ${level})`);
  void Diag.alert({
    title: inBackground && wasPlaying ? "La música se detuvo" : "JJMusik tuvo un problema",
    message,
    offerBattery: inBackground,
  })
    .then((a) => a?.action === "report" && requestReport({ crash: message }))
    .catch(() => undefined);
}

// La primera vez que suena música, pide permiso para seguir sonando con la app cerrada
// (OnePlus y otros cierran las apps en segundo plano si no lo tienen). Se pregunta 2 veces como mucho.
const ASK_KEY = "jjmusik-pregunta-segundo-plano-v2";
let asked = false;
async function askBackgroundOnce() {
  if (!native || asked || Capacitor.getPlatform() !== "android") return;
  asked = true;
  let r;
  try {
    r = await Diag.battery();
  } catch {
    return;
  }
  if (r.notifications === false) {
    // Primero el permiso de notificaciones (la ventana del propio Android; él decide si vuelve a preguntar).
    try {
      await Diag.notifications();
    } catch {
      // Sin permiso: la música suena igual, pero sin controles en la notificación.
    }
  }
  const times = Number(localStorage.getItem(ASK_KEY) ?? "0");
  if (r.unrestricted || times >= 2) return;
  localStorage.setItem(ASK_KEY, String(times + 1));
  toast("¿Que la música siga con la app cerrada?", {
    description: "Permite a JJMusik funcionar en segundo plano",
    duration: 12000,
    action: { label: "Permitir", onClick: () => void Diag.allowBackground().catch(() => undefined) },
  });
}
