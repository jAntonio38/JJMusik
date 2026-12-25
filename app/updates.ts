// Busca si hay una versión nueva de JJMusik en GitHub (el repositorio es público,
// así que no hace falta iniciar sesión). Se mira al abrir la app y al volver a ella.
import { APP_VERSION } from "./version";
import { useSyncExternalStore } from "react";
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { crumb, openExternal } from "./diagnostics";
import { toast } from "../helpers/toast";

const API = "https://api.github.com/repos/jAntonio38/JJMusik/releases/latest";
export const APK_URL = "https://github.com/jAntonio38/JJMusik/releases/latest/download/JJMusik.apk";
const KEY = "jjmusik-actualizacion";

export type UpdateResult =
  | { status: "new"; latest: number }
  | { status: "current"; latest: number }
  | { status: "error" };

/** "JJMusik (versión 24)" → 24 */
function versionOf(name: string | undefined): number | null {
  const m = name?.match(/versi[oó]n\s*(\d+)/i) ?? name?.match(/(\d+)\s*\)?\s*$/);
  return m ? Number(m[1]) : null;
}

export async function checkForUpdate(): Promise<UpdateResult> {
  const mine = Number(APP_VERSION);
  try {
    const ctl = new AbortController();
    const timer = window.setTimeout(() => ctl.abort(), 10_000);
    const res = await fetch(API, { headers: { Accept: "application/vnd.github+json" }, signal: ctl.signal, cache: "no-store" });
    window.clearTimeout(timer);
    if (!res.ok) return { status: "error" };
    const data = (await res.json()) as { name?: string; tag_name?: string };
    const latest = versionOf(data.name) ?? versionOf(data.tag_name);
    if (latest == null) return { status: "error" };
    try {
      localStorage.setItem(KEY, JSON.stringify({ at: Date.now(), latest }));
    } catch {
      // sin guardar: se vuelve a mirar la próxima vez
    }
    // Compilada fuera de GitHub (sin número): no se avisa.
    if (!Number.isFinite(mine) || mine <= 0) return { status: "current", latest };
    return latest > mine ? { status: "new", latest } : { status: "current", latest };
  } catch {
    return { status: "error" };
  }
}

// ---- Actualizar sin salir de la app
interface UpdatePlugin {
  state(): Promise<{ ready: number; allowed: boolean }>;
  download(): Promise<{ ready: number }>;
  cancel(): Promise<void>;
  /** opened: false si falta que el usuario permita instalar. */
  install(o: { ask: boolean }): Promise<{ opened: boolean }>;
  addListener(event: "progress", f: (p: { got: number; total: number }) => void): Promise<PluginListenerHandle>;
}
const Update = registerPlugin<UpdatePlugin>("Update");
export const native = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("Update");

export type UpdateStep =
  | { step: "idle" }
  | { step: "downloading"; got: number; total: number }
  /** Descargada y comprobada. `blocked`: Android aún no permite que JJMusik la instale. */
  | { step: "ready"; version: number; blocked?: boolean }
  | { step: "failed"; why: string };
let now: UpdateStep = { step: "idle" };
const watchers = new Set<() => void>();
const set = (s: UpdateStep) => {
  now = s;
  for (const f of watchers) f();
};
export const useUpdateStep = () =>
  useSyncExternalStore(
    (f) => {
      watchers.add(f);
      return () => watchers.delete(f);
    },
    () => now,
    () => now,
  );

/** Baja la versión nueva dentro de la app y abre el instalador. En el navegador, abre la descarga. */
export async function downloadUpdate(): Promise<void> {
  if (!native()) return void openExternal(APK_URL);
  if (now.step === "downloading") return;
  if (now.step === "ready") return installUpdate();
  set({ step: "downloading", got: 0, total: 0 });
  let ear: PluginListenerHandle | undefined;
  try {
    ear = await Update.addListener("progress", (p) => now.step === "downloading" && set({ step: "downloading", ...p }));
    const { ready } = await Update.download();
    if (!ready) throw new Error("No se pudo comprobar la descarga");
    crumb(`actualización ${ready} descargada`);
    set({ step: "ready", version: ready });
    // Si está mirando otra app, se instala cuando vuelva: Android no deja abrir pantallas de fondo.
    if (document.visibilityState === "visible") await installUpdate();
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    crumb(`actualización: ${why}`);
    set(why === "cancelada" ? { step: "idle" } : { step: "failed", why });
  } finally {
    void ear?.remove();
  }
}
export const cancelUpdate = () => void Update.cancel();

export async function installUpdate(): Promise<void> {
  if (now.step !== "ready") return;
  const { version } = now;
  try {
    const { opened } = await Update.install({ ask: true });
    set({ step: "ready", version, blocked: !opened });
  } catch (e) {
    set({ step: "failed", why: e instanceof Error ? e.message : String(e) });
  }
}

/** Salida de emergencia si lo de dentro falla. */
export const downloadInBrowser = () => void openExternal(APK_URL);

/** ¿Quedó una versión descargada sin instalar? (Android puede cerrar la app al dar el permiso). */
async function pendingUpdate(): Promise<number> {
  if (!native() || now.step !== "idle") return 0;
  try {
    const { ready } = await Update.state();
    if (ready && now.step === "idle") set({ step: "ready", version: ready });
    return ready;
  } catch {
    return 0;
  }
}

let openAbout: () => void = () => undefined;
/** Quién abre la ventana de la app, donde se ve el avance. */
export const onShowUpdate = (f: () => void) => {
  openAbout = f;
};
const begin = () => {
  if (native()) openAbout();
  void downloadUpdate();
};

/** Aviso con botón «Descargar». */
export function announceUpdate(latest: number) {
  toast.info(`Hay una versión nueva (${latest})`, {
    id: "jjmusik-actualizacion",
    description: "Se instala encima: tu música y tus ajustes se quedan.",
    duration: 15_000,
    action: { label: native() ? "Actualizar" : "Descargar", onClick: begin },
  });
}

/** Con la app abierta o en segundo plano se vuelve a mirar al regresar, como mucho cada 2 horas. */
const AGAIN = 2 * 60 * 60 * 1000;
/** Si se abre y se cierra muchas veces seguidas no hace falta preguntar cada vez. */
const QUICK = 10 * 60 * 1000;

/** Decide qué hacer con lo que se sabe: avisar ya, volver a mirar o nada. Aparte para poder probarlo. */
export function updatePlan(last: { at?: number; latest?: number }, mine: number, now: number, opening: boolean): "tell" | "look" | "wait" {
  const age = last.at && last.at <= now ? now - last.at : Infinity;
  if (age >= (opening ? QUICK : AGAIN)) return "look";
  // Al abrir se recuerda siempre la que falta por instalar; al volver del segundo plano no se insiste.
  return opening && mine > 0 && (last.latest ?? 0) > mine ? "tell" : "wait";
}

function readLast(): { at?: number; latest?: number } {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "{}") as { at?: number; latest?: number } | null) ?? {};
  } catch {
    return {};
  }
}

let looking = false;
async function lookNow(opening: boolean) {
  if (looking) return;
  const last = readLast();
  const plan = updatePlan(last, Number(APP_VERSION), Date.now(), opening);
  if (plan === "wait") return;
  if (plan === "tell") return announceUpdate(last.latest!);
  looking = true;
  const r = await checkForUpdate();
  looking = false;
  if (r.status === "new") announceUpdate(r.latest);
  // Sin internet: si ya se sabía de una, se recuerda igual.
  else if (r.status === "error" && opening && (last.latest ?? 0) > Number(APP_VERSION)) announceUpdate(last.latest!);
}

/** Al abrir la app mira siempre si hay una versión nueva (sin avisos de error si no hay internet). */
export function autoCheckForUpdate() {
  if (!APP_VERSION) return;
  void pendingUpdate().then((ready) => {
    if (!ready) return void window.setTimeout(() => void lookNow(true), 3500);
    window.setTimeout(
      () =>
        toast.info(`La versión ${ready} está lista para instalar`, {
          id: "jjmusik-actualizacion",
          description: "Ya se descargó. Solo falta tocar «Instalar».",
          duration: 15_000,
          action: { label: "Instalar", onClick: begin },
        }),
      2500,
    );
  });
  // La música deja la app viva días enteros: también se mira al volver a ella.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && now.step === "idle") window.setTimeout(() => void lookNow(false), 1200);
  });
}
