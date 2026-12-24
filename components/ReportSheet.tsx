// «Reportar un fallo»: el usuario cuenta qué pasó, ve todo lo que se mandaría y elige por dónde.
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Copy, ImagePlus, Loader2, Mail, Share2, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { appLog, backgroundFacts, deviceInfo } from "../app/diagnostics";
import { onBackButton } from "../app/nativeShell";
import { onReportRequest, REPORT_EMAIL, sendReport, shrinkImage } from "../app/report";
import { APP_VERSION } from "../app/version";
import { fullReport, shortReport, type ReportData } from "../helpers/reportText";
import { allTrims } from "../helpers/trims";
import { toast } from "../helpers/toast";
import type { Player } from "../helpers/usePlayer";
import styles from "./ReportSheet.module.css";

export const ReportSheet = ({ player, design, theme }: { player: Player; design: string; theme: string }) => {
  const [open, setOpen] = useState(false);
  const [crash, setCrash] = useState<string>();
  const [what, setWhat] = useState("");
  const [photo, setPhoto] = useState<{ base64: string; url: string } | null>(null);
  const [withLog, setWithLog] = useState(true);
  const [seeAll, setSeeAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [allowed, setAllowed] = useState("");
  const file = useRef<HTMLInputElement>(null);

  useEffect(
    () =>
      onReportRequest((r) => {
        setCrash(r.crash);
        setSeeAll(false);
        void backgroundFacts().then(setAllowed);
        setOpen(true);
      }),
    [],
  );
  useEffect(() => (open ? onBackButton(() => setOpen(false)) : undefined), [open]);

  const data = useMemo((): ReportData | null => {
    if (!open) return null;
    const log = appLog();
    return {
      what,
      version: APP_VERSION || "de desarrollo",
      device: deviceInfo(),
      facts: [
        `Canciones: ${player.tracks.length} · Listas: ${player.playlists.length} · Recortadas: ${Object.keys(allTrims()).length}`,
        `Diseño: ${design} · Tema: ${theme} · Transición: ${player.crossfade} s · Mejora: ${player.enhance.on ? player.enhance.strength : "apagada"}`,
        ...(allowed ? [allowed] : []),
      ],
      crash,
      log: withLog ? [...(log.before.length ? ["(la vez anterior)", ...log.before.slice(-25), "(esta vez)"] : []), ...log.now.slice(-60)] : undefined,
    };
  }, [open, what, crash, allowed, withLog, player.tracks.length, player.playlists.length, player.crossfade, player.enhance, design, theme]);
  // Al cerrar se queda con lo último, para que la hoja se despida con calma.
  const last = useRef<ReportData | null>(null);
  if (data) last.current = data;
  if (!last.current) return null;
  const shown = last.current;

  const full = fullReport(shown);
  const subject = `JJMusik ${shown.version}: ${what.trim().split("\n")[0].slice(0, 60) || "la app se cerró"}`;
  const ready = !busy && (what.trim().length > 2 || !!crash);

  const send = async (by: "share" | "email") => {
    setBusy(true);
    try {
      const sent = await sendReport({ text: by === "share" && photo ? shortReport(shown) : full, subject, image: photo?.base64 }, by);
      if (sent) {
        setOpen(false);
        setWhat("");
        setPhoto(null);
      }
    } catch (e) {
      toast.error("No se pudo abrir", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" hideClose className={styles.sheet}>
        <header className={styles.head}>
          <span className={styles.grab} aria-hidden="true" />
          <div className={styles.headRow}>
            <div>
              <SheetTitle className={styles.title}>Reportar un fallo</SheetTitle>
              <SheetDescription className={styles.sub}>Cuéntanos qué pasó y lo arreglamos</SheetDescription>
            </div>
            <SheetClose className={styles.close} aria-label="Cerrar">
              <X size={18} />
            </SheetClose>
          </div>
        </header>
        <div className={styles.body}>
          {crash && <p className={styles.crash}>Se adjunta el informe del cierre de la app. Si recuerdas qué estabas haciendo, escríbelo.</p>}
          <textarea
            className={styles.what}
            aria-label="Qué pasó"
            rows={4}
            maxLength={3000}
            value={what}
            placeholder={"Qué estabas haciendo y qué salió mal.\nPor ejemplo: «Al tocar siguiente, la canción no suena»."}
            onChange={(e) => setWhat(e.target.value)}
          />
          <input
            ref={file}
            type="file"
            accept="image/*"
            hidden
            aria-label="Elegir captura"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) shrinkImage(f).then(setPhoto, () => toast.error("No se pudo abrir esa imagen"));
            }}
          />
          {photo ? (
            <div className={styles.photo}>
              <img src={photo.url} alt="Captura que se enviará" />
              <span>Captura lista</span>
              <button type="button" aria-label="Quitar captura" onClick={() => setPhoto(null)}>
                <X size={17} />
              </button>
            </div>
          ) : (
            <button type="button" className={styles.wide} onClick={() => file.current?.click()}>
              <ImagePlus size={18} /> Agregar una captura
            </button>
          )}
          <label className={styles.opt}>
            <input type="checkbox" checked={withLog} onChange={(e) => setWithLog(e.target.checked)} />
            <span>
              Incluir el registro de la app
              <small>Los últimos pasos que hizo. Ayuda mucho a encontrar el fallo.</small>
            </span>
          </label>
          <button type="button" className={styles.see} aria-expanded={seeAll} onClick={() => setSeeAll((v) => !v)}>
            Ver todo lo que se envía <ChevronDown size={17} />
          </button>
          {seeAll && <pre className={styles.text}>{full}</pre>}
          <p className={styles.note}>
            No lleva tu nombre, tu correo ni los nombres de tus canciones, salvo lo que tú escribas o se vea en la captura.
            {photo && " Al compartir con captura se manda un resumen, porque WhatsApp corta los textos largos."}
          </p>
        </div>
        <footer className={styles.foot}>
          <button type="button" className={styles.main} disabled={!ready} onClick={() => void send("share")}>
            {busy ? <Loader2 size={18} className={styles.spin} /> : <Share2 size={18} />} Enviar por WhatsApp u otra app
          </button>
          <div className={styles.two}>
            {REPORT_EMAIL && (
              <button type="button" className={styles.wide} disabled={!ready} onClick={() => void send("email")}>
                <Mail size={17} /> Por correo
              </button>
            )}
            <button
              type="button"
              className={styles.wide}
              disabled={!ready}
              onClick={() =>
                void navigator.clipboard.writeText(full).then(
                  () => toast.success("Reporte copiado"),
                  () => toast.error("No se pudo copiar"),
                )
              }
            >
              <Copy size={17} /> Copiar
            </button>
          </div>
        </footer>
      </SheetContent>
    </Sheet>
  );
};
