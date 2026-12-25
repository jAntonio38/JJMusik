// Modo bit-perfect: un «reproductor» que se comporta como el elemento <audio> de la página, pero toca
// con el motor nativo (PurePlugin). Lo que el motor no puede abrir, o si falla, suena como siempre.
import { useSyncExternalStore } from "react";
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { crumb } from "./diagnostics";

interface PureEvent {
  id: number;
  kind: "loaded" | "playing" | "tick" | "paused" | "seeked" | "ended" | "error";
  detail: string;
  pos: number;
  duration: number;
  rate: number;
  bits: number;
  perfect: boolean;
  /** sin-dac, android, formato, rechazado, decodificador; vacío si es bit-perfect. */
  why: string;
  device: string;
}
export interface PureStatus {
  sdk: number;
  dac: string | null;
  /** «44100/16», «96000/24»… */
  formats: string[];
}
interface PurePlugin {
  status(): Promise<PureStatus>;
  open(o: { id: number; uri: string; at: number; play: boolean; bits: number }): Promise<void>;
  play(): Promise<void>;
  pause(): Promise<void>;
  seek(o: { t: number }): Promise<void>;
  stop(): Promise<void>;
  addListener(event: "state", f: (e: PureEvent) => void): Promise<PluginListenerHandle>;
}
const Pure = registerPlugin<PurePlugin>("Pure");

const KEY = "jjmusik-puro";
export const pureAvailable = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === "android" && Capacitor.isPluginAvailable("Pure");
const wanted = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};
/** Cómo empieza la app. Después se cambia sin reiniciar: usePlayer pasa la canción de un motor al otro. */
export const startsPure = () => pureAvailable() && wanted();
export function rememberPure(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    // Sin espacio: solo no se recordará la próxima vez.
  }
}
// El motor nativo vive fuera de la página: si la página se recarga, él seguiría tocando sin nadie
// que lo controle. Cada página nueva empieza por callarlo.
if (pureAvailable()) void Pure.stop().catch(() => undefined);
export const pureStatus = () => Pure.status();

// ---- Lo que está pasando ahora, para la pestaña Salida
export interface PureNow {
  perfect: boolean;
  why: string;
  rate: number;
  bits: number;
  device: string;
}
let state: PureNow | null = null;
const watchers = new Set<() => void>();
const publish = (s: PureNow | null) => {
  state = s;
  for (const f of watchers) f();
};
export const usePureNow = () =>
  useSyncExternalStore(
    (f) => {
      watchers.add(f);
      return () => watchers.delete(f);
    },
    () => state,
    () => state,
  );

/** Bits por muestra de cada canción: el motor los necesita antes de abrirla. */
const depths = new Map<string, number>();
export const knowDepth = (url: string, bits: number | undefined) => void (bits && pureAvailable() && depths.set(url, bits));

/** Elementos internos que la notificación no debe seguir por su cuenta, y cómo seguir al de fuera. */
export const quietMedia = new WeakSet<HTMLMediaElement>();
export const deckHooks: { watch: ((el: HTMLMediaElement) => void) | null } = { watch: null };

const FORWARD = ["play", "pause", "playing", "waiting", "timeupdate", "durationchange", "loadedmetadata", "seeked", "ended", "error", "ratechange"];

export class PureDeck extends EventTarget {
  private web = new Audio();
  private mode: "web" | "pure" = "web";
  private url = "";
  private uri = "";
  private id = 0;
  private opened = false;
  private isPaused = true;
  private isEnded = false;
  private length = NaN;
  private ready = 0;
  private jumping = false;
  /** Segundo conocido y cuándo se supo. */
  private at = 0;
  private since = 0;
  private running = false;
  private timer = 0;
  private wake: { ok: () => void; no: (e: Error) => void }[] = [];
  preload = "metadata";

  constructor() {
    super();
    quietMedia.add(this.web);
    for (const k of FORWARD) this.web.addEventListener(k, () => this.mode === "web" && this.emit(k));
    void Pure.addListener("state", (e) => this.hear(e));
  }
  private emit(k: string) {
    this.dispatchEvent(new Event(k));
  }

  // ---------- igual que un <audio>
  get src() {
    return this.mode === "web" ? this.web.src : this.url;
  }
  set src(v: string) {
    this.halt();
    const u = /_jjmusik_cancion\/\?u=([^&]+)/.exec(v);
    this.url = v;
    if (!u) {
      if (this.mode === "pure") void Pure.stop();
      this.mode = "web";
      publish(null);
      this.web.src = v;
      return;
    }
    if (this.mode === "web") {
      this.web.pause();
      this.web.removeAttribute("src");
      this.web.load();
    }
    this.mode = "pure";
    this.uri = decodeURIComponent(u[1]);
    this.load();
  }
  load() {
    if (this.mode === "web") return this.web.load();
    this.halt();
    this.opened = false;
    this.isPaused = true;
    this.isEnded = false;
    this.length = NaN;
    this.ready = 0;
    this.at = 0;
    const id = ++this.id;
    // Si enseguida piden reproducir o saltar, se abre una sola vez y ya en su sitio.
    window.setTimeout(() => id === this.id && !this.opened && this.mode === "pure" && this.uri && this.open(false), 60);
  }
  getAttribute(n: string) {
    return this.mode === "web" ? this.web.getAttribute(n) : n === "src" ? this.url || null : null;
  }
  removeAttribute(n: string) {
    if (n !== "src") return;
    this.halt();
    this.url = this.uri = "";
    this.id++;
    if (this.mode === "pure") void Pure.stop();
    this.mode = "web";
    publish(null);
    this.web.removeAttribute("src");
  }
  get paused() {
    return this.mode === "web" ? this.web.paused : this.isPaused;
  }
  get ended() {
    return this.mode === "web" ? this.web.ended : this.isEnded;
  }
  get duration() {
    return this.mode === "web" ? this.web.duration : this.length;
  }
  get readyState() {
    return this.mode === "web" ? this.web.readyState : this.ready;
  }
  get seeking() {
    return this.mode === "web" ? this.web.seeking : this.jumping;
  }
  get error() {
    return this.mode === "web" ? this.web.error : null;
  }
  get currentTime() {
    if (this.mode === "web") return this.web.currentTime;
    const t = this.running && !this.jumping ? this.at + (performance.now() - this.since) / 1000 : this.at;
    return Number.isFinite(this.length) ? Math.min(t, this.length) : t;
  }
  set currentTime(t: number) {
    if (this.mode === "web") {
      this.web.currentTime = t;
      return;
    }
    this.at = Math.max(0, t);
    this.since = performance.now();
    this.isEnded = false;
    if (!this.opened) return;
    this.jumping = true;
    void Pure.seek({ t: this.at });
  }
  // Tocar el volumen o la velocidad cambiaría los bits: aquí no hacen nada.
  get volume() {
    return this.web.volume;
  }
  set volume(v: number) {
    this.web.volume = v;
  }
  get muted() {
    return this.web.muted;
  }
  set muted(v: boolean) {
    this.web.muted = v;
  }
  get playbackRate() {
    return this.mode === "web" ? this.web.playbackRate : 1;
  }
  set playbackRate(v: number) {
    this.web.playbackRate = v;
  }
  get defaultPlaybackRate() {
    return this.web.defaultPlaybackRate;
  }
  set defaultPlaybackRate(v: number) {
    this.web.defaultPlaybackRate = v;
  }

  play(): Promise<void> {
    deckHooks.watch?.(this as unknown as HTMLMediaElement);
    if (this.mode === "web") return this.web.play();
    if (!this.uri) return Promise.reject(new Error("sin canción"));
    const was = this.isPaused;
    this.isPaused = false;
    if (this.isEnded) {
      this.isEnded = false;
      this.at = 0;
    }
    if (was) this.emit("play");
    if (this.opened) void Pure.play();
    else this.open(true);
    return new Promise((ok, no) => this.wake.push({ ok, no }));
  }
  pause() {
    if (this.mode === "web") return this.web.pause();
    if (this.isPaused) return;
    this.halt();
    this.isPaused = true;
    void Pure.pause();
    this.emit("pause");
  }
  /** Suelta el DAC (va a sonar la radio o el otro motor); al volver a dar play se abre donde iba. */
  async rest(): Promise<void> {
    if (this.mode !== "pure") return this.web.pause();
    this.pause();
    // También anula una apertura que estuviera por empezar.
    this.id++;
    if (!this.opened) return;
    this.opened = false;
    await Pure.stop().catch(() => undefined);
  }

  // ---------- por dentro
  private halt() {
    this.at = this.mode === "pure" ? this.currentTime : 0;
    this.running = false;
    window.clearInterval(this.timer);
    this.settle(null);
  }
  private settle(e: Error | null) {
    for (const w of this.wake.splice(0)) {
      if (e) w.no(e);
      else w.ok();
    }
  }
  private open(play: boolean) {
    this.opened = true;
    if (!this.id) this.id = 1;
    Pure.open({ id: this.id, uri: this.uri, at: this.at, play, bits: depths.get(this.url) ?? 16 }).catch((e: unknown) => this.fall(String(e)));
  }
  /** El motor nativo no puede con esta canción: sigue por el camino normal, en el mismo punto. */
  private fall(why: string) {
    if (this.mode !== "pure") return;
    crumb(`bit-perfect no pudo: ${why.slice(0, 120)}`);
    const t = this.at;
    const play = !this.isPaused;
    this.running = false;
    window.clearInterval(this.timer);
    this.mode = "web";
    this.id++;
    void Pure.stop();
    publish({ perfect: false, why: "archivo", rate: 0, bits: 0, device: "" });
    this.web.src = this.url;
    if (t > 0) this.web.currentTime = t;
    if (play) this.web.play().then(() => this.settle(null), (e: Error) => this.settle(e));
    else this.settle(null);
  }
  private sync(pos: number) {
    this.at = pos;
    this.since = performance.now();
  }
  private hear(e: PureEvent) {
    if (this.mode !== "pure" || e.id !== this.id) return;
    if (e.duration > 0 && e.duration !== this.length) {
      this.length = e.duration;
      this.emit("durationchange");
    }
    switch (e.kind) {
      case "loaded":
        this.ready = 4;
        crumb(`bit-perfect: ${e.perfect ? "sí" : `no (${e.why})`}, ${e.rate} Hz, ${e.bits} bits`);
        publish({ perfect: e.perfect, why: e.why, rate: e.rate, bits: e.bits, device: e.device });
        this.emit("loadedmetadata");
        break;
      case "playing":
        // Siguió solo (terminó una llamada): la pantalla debe enterarse.
        if (this.isPaused) {
          this.isPaused = false;
          this.emit("play");
        }
        if (!this.jumping) this.sync(e.pos);
        this.jumping = false;
        this.running = true;
        window.clearInterval(this.timer);
        this.timer = window.setInterval(() => !document.hidden && this.emit("timeupdate"), 250);
        this.settle(null);
        this.emit("playing");
        break;
      case "tick":
        if (this.running && !this.jumping) {
          this.sync(e.pos);
          this.emit("timeupdate");
        }
        break;
      case "seeked":
        this.jumping = false;
        this.sync(e.pos);
        this.emit("seeked");
        this.emit("timeupdate");
        break;
      case "paused":
        this.sync(e.pos);
        // La pausó el sistema: otra app, una llamada o se desconectó el DAC.
        if (!this.isPaused) {
          this.running = false;
          window.clearInterval(this.timer);
          this.isPaused = true;
          this.emit("pause");
        }
        break;
      case "ended":
        this.running = false;
        window.clearInterval(this.timer);
        this.sync(e.duration);
        this.isEnded = true;
        this.isPaused = true;
        this.emit("timeupdate");
        this.emit("pause");
        this.emit("ended");
        break;
      case "error":
        this.fall(e.detail);
    }
  }
}

let deck: PureDeck | null = null;
/** Se crea la primera vez que hace falta: quien no usa este modo no lo tiene ni en reposo. */
export const pureDeck = () => (deck ??= new PureDeck()) as unknown as HTMLAudioElement;
export const restDeck = () => deck?.rest() ?? Promise.resolve();
