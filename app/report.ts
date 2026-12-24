// Reportar un fallo: por la app que el usuario elija (WhatsApp, Telegram…) o al correo de JJMusik.
// Nada se envía solo: siempre se abre la otra app con el mensaje listo y el usuario decide.
import { Capacitor, registerPlugin } from "@capacitor/core";

/** Correo público de JJMusik para reportes. Está a la vista de todos a propósito: es solo para esto. */
export const REPORT_EMAIL = "JJmusikreportes@gmail.com";

interface ReportPlugin {
  /** `email`: abre una app de correo dirigida a él. `image`: JPEG en base64. */
  send(o: { text: string; subject: string; email?: string; image?: string }): Promise<void>;
}
const Report = registerPlugin<ReportPlugin>("Report");
const native = () => Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("Report");

type Listener = (r: { crash?: string }) => void;
let listener: Listener | null = null;
let waiting: { crash?: string } | null = null;
/** La hoja de reporte se apunta aquí; si ya había una petición (cierre al abrir), se abre enseguida. */
export const onReportRequest = (f: Listener) => {
  listener = f;
  if (waiting) {
    f(waiting);
    waiting = null;
  }
  return () => {
    if (listener === f) listener = null;
  };
};
export function requestReport(r: { crash?: string } = {}) {
  if (listener) listener(r);
  else waiting = r;
}

/** Captura reducida y sin datos ocultos (lugar, fecha…): se vuelve a dibujar. */
export async function shrinkImage(file: Blob): Promise<{ base64: string; url: string }> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const url = c.toDataURL("image/jpeg", 0.86);
  return { base64: url.slice(url.indexOf(",") + 1), url };
}

/** Devuelve false si el usuario cerró el menú de compartir. */
export async function sendReport(o: { text: string; subject: string; image?: string }, by: "share" | "email"): Promise<boolean> {
  const email = by === "email" ? REPORT_EMAIL : undefined;
  if (native()) {
    await Report.send({ ...o, email });
    return true;
  }
  if (email) {
    window.location.href = `mailto:${email}?subject=${encodeURIComponent(o.subject)}&body=${encodeURIComponent(o.text.slice(0, 1800))}`;
    return true;
  }
  if (!navigator.share) throw new Error("Este navegador no puede compartir. Usa «Copiar»");
  try {
    await navigator.share({ title: o.subject, text: o.text });
    return true;
  } catch (e) {
    if ((e as Error).name === "AbortError") return false;
    throw e;
  }
}
