// Le cuenta al widget de la pantalla de inicio qué suena, y recibe sus botones.
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { getCoverColors } from "../helpers/coverColors";
import { crumb } from "./diagnostics";

export type WidgetAction = "play" | "pause" | "previoustrack" | "nexttrack" | "favorite";

interface Patch {
  title?: string;
  artist?: string;
  /** Es la radio: no hay duración ni barra de progreso. */
  live?: boolean;
  /** data: URL, o "" si no tiene. */
  cover?: string;
  c1?: string;
  c2?: string;
  playing?: boolean;
  /** La canción es favorita. */
  fav?: boolean;
  position?: number;
  duration?: number;
  rate?: number;
  /** Saltó de lugar: que se vea ya. */
  now?: boolean;
}

interface WidgetPlugin {
  ready(): Promise<{ action?: WidgetAction }>;
  update(p: Patch): Promise<void>;
  info(): Promise<{ placed: number; canPin: boolean }>;
  pin(): Promise<{ ok: boolean }>;
  keepScreenOn(o: { on: boolean }): Promise<void>;
  addListener(e: "action", fn: (d: { action: WidgetAction }) => void): Promise<PluginListenerHandle>;
}

const Widget = registerPlugin<WidgetPlugin>("Widget");
export const hasWidget = Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("Widget");

// ---- Lo que suena
let pending: Patch = {};
let timer = 0;
/** Junta los cambios que llegan casi a la vez (pausa + posición) en un solo aviso. */
function push(p: Patch) {
  if (!hasWidget) return;
  pending = { ...pending, ...p, now: pending.now || p.now };
  if (timer) return;
  timer = window.setTimeout(() => {
    timer = 0;
    const all = pending;
    pending = {};
    if (!all.now) delete all.now;
    Widget.update(all).catch(() => undefined);
  }, 60);
}

const toHex = (css: string) => {
  const g = document.createElement("canvas").getContext("2d");
  if (!g) return "#ff2e93";
  g.fillStyle = "#ff2e93";
  g.fillStyle = css;
  return g.fillStyle;
};

let songSeq = 0;
/** `cover` convierte la portada en una imagen pequeña que Android pueda leer. */
export async function widgetSong(m: { title: string; artist: string } | null, cover: () => Promise<string | null>) {
  if (!hasWidget) return;
  const mine = ++songSeq;
  push({ title: m?.title ?? "", artist: m?.artist ?? "", live: !!m?.artist.startsWith("Radio en vivo") });
  const src = m ? await cover().catch(() => null) : null;
  if (mine !== songSeq) return;
  const img = src?.startsWith("data:") ? src : "";
  const colors = img ? await getCoverColors(img) : null;
  if (mine !== songSeq) return;
  push({ cover: img, c1: toHex(colors?.[0] ?? "#ff2e93"), c2: toHex(colors?.[1] ?? "#8b3dff") });
}

export const widgetFavorite = (fav: boolean) => push({ fav });
export const widgetPlaying = (playing: boolean) => push({ playing });

let last = { position: 0, at: 0, rate: 1 };
export function widgetPosition(position: number, duration: number, rate: number) {
  if (!hasWidget) return;
  const t = performance.now();
  const expected = last.position + ((t - last.at) / 1000) * last.rate;
  const jumped = Math.abs(position - expected) > 1.5;
  last = { position, at: t, rate };
  push({ position, duration, rate, now: jumped });
}

// ---- Sus botones
type Handlers = Map<string, (d: { action: MediaSessionAction }) => void>;
let handlers: Handlers = new Map();
let onFavorite = () => {};
/** Qué hace el corazón del widget. */
export const setWidgetFavorite = (fn: () => void) => {
  onFavorite = fn;
};
const run = (action: WidgetAction | undefined) => {
  if (!action) return;
  crumb(`widget: ${action}`);
  if (action === "favorite") onFavorite();
  else handlers.get(action)?.({ action });
};

export function installWidget(h: Handlers) {
  if (!hasWidget) return;
  handlers = h;
  void Widget.addListener("action", (d) => run(d.action)).catch(() => undefined);
}

let started = false;
/** La biblioteca ya cargó: si la app se abrió desde un botón del widget, se cumple. */
export function widgetReady() {
  if (!hasWidget || started) return;
  started = true;
  Widget.ready().then(
    // Un respiro para que la última canción termine de prepararse.
    (r) => r.action && window.setTimeout(() => run(r.action), 350),
    () => undefined,
  );
}

/** Pide a Android que ofrezca poner el widget. Devuelve false si hay que ponerlo a mano. */
export const pinWidget = () => (hasWidget ? Widget.pin().then((r) => r.ok, () => false) : Promise.resolve(false));

// ---- Pantalla encendida
const wanted = new Set<object>();
let lock: { release(): Promise<void> } | null = null;
let isOn = false;
async function apply() {
  const on = wanted.size > 0;
  if (on === isOn) return;
  isOn = on;
  if (hasWidget) {
    await Widget.keepScreenOn({ on }).catch(() => undefined);
    return;
  }
  // En el navegador hay una función estándar para lo mismo.
  try {
    if (on) lock = (await navigator.wakeLock?.request("screen")) ?? null;
    else await lock?.release();
  } catch {
    // Sin permiso o sin soporte: la pantalla se apagará como siempre.
  }
  if (!on) lock = null;
}
/** Mantiene la pantalla encendida hasta llamar a la función que devuelve. */
export function holdScreen(): () => void {
  const me = {};
  wanted.add(me);
  void apply();
  return () => {
    wanted.delete(me);
    // Al pasar de la letra al visualizador no hace falta apagar y volver a encender.
    window.setTimeout(() => void apply(), 50);
  };
}
