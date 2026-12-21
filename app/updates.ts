// Busca si hay una versión nueva de JJMusik en GitHub (el repositorio es público,
// así que no hace falta iniciar sesión). Al abrir la app se mira como mucho cada 6 horas.
import { APP_VERSION } from "./version";
import { openExternal } from "./diagnostics";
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

export const downloadUpdate = () => void openExternal(APK_URL);

/** Aviso con botón «Descargar». */
export function announceUpdate(latest: number) {
  toast.info(`Hay una versión nueva (${latest})`, {
    id: "jjmusik-actualizacion",
    description: "Descárgala e instálala encima: tu música y tus ajustes se quedan.",
    duration: 15_000,
    action: { label: "Descargar", onClick: downloadUpdate },
  });
}

/** Al abrir la app: mira en silencio (sin avisos de error si no hay internet). */
export function autoCheckForUpdate() {
  if (!APP_VERSION) return;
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
