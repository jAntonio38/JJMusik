// Busca si hay una versión nueva de JJMusik en GitHub (el repositorio es público,
// así que no hace falta iniciar sesión). Al abrir la app se mira como mucho cada 6 horas.
import { APP_VERSION } from "./version";
import { useSyncExternalStore } from "react";
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { crumb, openExternal } from "./diagnostics";
import { toast } from "../helpers/toast";

const API = "https://api.github.com/repos/jAntonio38/JJMusik/releases/latest";
export const APK_URL = "https://github.com/jAntonio38/JJMusik/releases/latest/download/JJMusik.apk";
const KEY = "jjmusik-actualizacion";
const EVERY = 6 * 60 * 60 * 1000;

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

/** Al abrir la app: mira en silencio (sin avisos de error si no hay internet). */
export function autoCheckForUpdate() {
  if (!APP_VERSION) return;
  void pendingUpdate().then((ready) => {
    if (!ready) return lookNow();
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
}

function lookNow() {
  let last: { at?: number; latest?: number } = {};
  try {
    last = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  } catch {
    last = {};
  }
  if (last.at && Date.now() - last.at < EVERY) {
    // Ya se miró hace poco: si entonces había una nueva, se recuerda.
    const mine = Number(APP_VERSION);
    if (last.latest && mine > 0 && last.latest > mine) window.setTimeout(() => announceUpdate(last.latest!), 4000);
    return;
  }
  window.setTimeout(() => {
    void checkForUpdate().then((r) => {
      if (r.status === "new") announceUpdate(r.latest);
    });
  }, 4000);
}
