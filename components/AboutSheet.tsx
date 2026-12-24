import { useState } from "react";
import { Check, ChevronDown, Copy, Download, FileText, FlaskConical, History, LifeBuoy, Loader2, RefreshCw, X } from "lucide-react";
import { appLog } from "../app/diagnostics";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { APP_BUILT, APP_COMMIT, APP_VERSION, CHANGELOG } from "../app/version";
import { checkForUpdate, downloadUpdate } from "../app/updates";
import { JJStudioCard } from "./JJStudio";
import styles from "./AboutSheet.module.css";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const HELP = [
  "En los visualizadores Barras, Círculo y Carátula, el botón «Estilo» cambia cómo se ven las barras. Pruébalos también a pantalla completa.",
  "Para poner el widget, mantén presionado un espacio vacío de tu pantalla de inicio, toca «Widgets» y busca JJMusik. Puedes cambiarle el tamaño.",
  "La alarma está en el menú (☰), en «Herramientas», y en la radio. Necesita internet para la emisora; si no hay, suena un tono.",
  "Si una letra va a destiempo, toca «···» debajo de ella y ajústala con − y +.",
  "¿Cambias de teléfono? En el menú (☰), al final, está «Copia de seguridad»: guarda tus listas, favoritas y emisoras en un archivo.",
  "Si una canción de YouTube trae un nombre largo, mantenla presionada y elige «Arreglar nombre». Para revisar todas, usa «Arreglar nombres» en el menú (☰).",
  "La velocidad, el temporizador para dormir y la transición entre canciones están en el botón «···» de la canción que suena.",
  "Desliza la portada a la izquierda para la siguiente canción y a la derecha para la anterior (en Vinilo, desliza el título).",
  "El ecualizador se abre con el botón «EQ»; para cerrarlo, desliza la hoja hacia abajo. Toca dos veces una barra para dejarla en 0.",
  "En la letra, toca una línea para saltar a esa parte, o ábrela a pantalla completa con el botón de las flechas.",
  "En la radio, toca una luz del planeta para escucharla o gira el dial. Usa internet: con datos móviles gasta más o menos lo mismo que escuchar música en línea.",
  "Abre el menú (☰) para ver tu resumen del mes o cambiar tu nombre. Todo eso se guarda solo en tu teléfono.",
  "Mantén presionada una canción para ver sus opciones: reproducir a continuación, añadir a la cola, ver información y más.",
  "En el diseño Vinilo puedes girar el disco con el dedo para avanzar o retroceder.",
  "Si las figuras del visualizador no van al golpe (pasa con audífonos Bluetooth), en la pestaña Visual toca «Calibrar con un clic».",
  "Si algo falla, en esta ventana abre «Registro de la app» y copia el detalle.",
  "Para que la música siga con la pantalla apagada, permite las notificaciones y la actividad en segundo plano de JJMusik.",
  "Si la app se cierra sola, al abrirla verás un informe: mándale una captura a quien te pasó la app.",
];

/** Ventana «Acerca de»: se abre al tocar el logo de JJMusik. */
export const AboutSheet = ({ open, onOpenChange }: Props) => {
  const version = APP_VERSION || "de desarrollo";
  // Las publicadas llevan número entero ("30"); las de prueba, decimales ("29.93").
  const stable = /^\d+$/.test(APP_VERSION);
  const [section, setSection] = useState<"changes" | "help" | "log" | null>(null);
  const [allChanges, setAllChanges] = useState(false);
  const [copied, setCopied] = useState(false);
  const toggle = (s: "changes" | "help" | "log") => setSection((cur) => (cur === s ? null : s));
  const log = section === "log" ? appLog() : null;
  const logText = log
    ? [
        `JJMusik ${version}`,
        "— Esta vez —",
        ...(log.now.length ? log.now : ["(nada)"]),
        ...(log.before.length ? ["", "— La vez anterior —", ...log.before] : []),
      ].join("\n")
    : "";
  const copyLog = () => {
    void navigator.clipboard?.writeText(logText).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      },
      () => undefined,
    );
  };
  const [upd, setUpd] = useState<
    { s: "idle" } | { s: "busy" } | { s: "new"; v: number } | { s: "ok" } | { s: "error" }
  >({ s: "idle" });
  const check = () => {
    setUpd({ s: "busy" });
    void checkForUpdate().then((r) =>
      setUpd(r.status === "new" ? { s: "new", v: r.latest } : r.status === "current" ? { s: "ok" } : { s: "error" }),
    );
  };
  const built = Number.isNaN(APP_BUILT.getTime())
    ? ""
    : APP_BUILT.toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" hideClose className={styles.sheet}>
        <span className={styles.grab} aria-hidden="true" />
        <SheetClose className={styles.close} aria-label="Cerrar">
          <X size={18} />
        </SheetClose>

        <div className={styles.brand}>
          <SheetTitle className={styles.logo}>
            <span className={styles.jj}>JJ</span>
            <span className={styles.musik}>Musik</span>
          </SheetTitle>
          <p className={styles.version}>
            Versión {version}
            <span className={styles.beta}>{stable ? "Estable" : "Beta"}</span>
          </p>
        </div>

        {stable ? (
          <SheetDescription className={styles.stable}>
            Si ves algún fallo, avisa con una captura o un video para arreglarlo en la siguiente versión.
          </SheetDescription>
        ) : (
        <SheetDescription asChild>
          <div className={styles.test}>
            <FlaskConical size={20} className={styles.testIcon} />
            <div>
              <strong>
                <span className={styles.dot} aria-hidden="true" />
                App en proceso de prueba
              </strong>
              <span>
                Estás usando una versión de prueba de JJMusik. Puede tener fallos: si ves alguno, avisa
                con una captura o un video para arreglarlo en la siguiente versión.
              </span>
            </div>
          </div>
        </SheetDescription>
        )}

        <div className={`${styles.update} ${upd.s === "new" ? styles.updateNew : ""}`} aria-live="polite">
          {upd.s === "new" ? (
            <>
              <div className={styles.updText}>
                <strong>Hay una versión nueva ({upd.v})</strong>
                <span>Descárgala e instálala encima: tu música y tus ajustes se quedan.</span>
              </div>
              <button type="button" className={styles.updBtn} onClick={downloadUpdate}>
                <Download size={16} /> Descargar
              </button>
            </>
          ) : (
            <>
              <div className={styles.updText}>
                <strong>
                  {upd.s === "ok"
                    ? "Tienes la versión más reciente"
                    : upd.s === "error"
                      ? "No se pudo comprobar"
                      : "Actualizaciones"}
                </strong>
                <span>
                  {upd.s === "error"
                    ? "Revisa tu conexión a internet e inténtalo de nuevo."
                    : upd.s === "ok"
                      ? "No hay nada nuevo por ahora."
                      : "La app también lo revisa sola al abrirse."}
                </span>
              </div>
              <button type="button" className={styles.updBtn} onClick={check} disabled={upd.s === "busy"}>
                {upd.s === "busy" ? <Loader2 size={16} className={styles.spin} /> : <RefreshCw size={16} />}
                {upd.s === "busy" ? "Buscando…" : "Buscar actualizaciones"}
              </button>
            </>
          )}
        </div>

        <div className={styles.rows}>
          <button
            type="button"
            className={styles.row}
            aria-expanded={section === "changes"}
            onClick={() => toggle("changes")}
          >
            <History size={19} />
            <span>Historial de cambios</span>
            <ChevronDown size={18} className={styles.chev} />
          </button>
          {section === "changes" && (
            <div className={styles.panel}>
              {(allChanges ? CHANGELOG : CHANGELOG.slice(0, 5)).map((r) => (
                <div key={r.version} className={styles.release}>
                  <p className={styles.relHead}>
                    Versión {r.version}
                    {r.date && <span className={styles.relDate}>{r.date}</span>}
                    {r.version === APP_VERSION && <span className={styles.now}>Esta versión</span>}
                  </p>
                  <ul>
                    {r.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </div>
              ))}
              {!allChanges && CHANGELOG.length > 5 && (
                <button type="button" className={styles.more} onClick={() => setAllChanges(true)}>
                  Ver todo el historial ({CHANGELOG.length} versiones)
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            className={styles.row}
            aria-expanded={section === "help"}
            onClick={() => toggle("help")}
          >
            <LifeBuoy size={19} />
            <span>Ayuda</span>
            <ChevronDown size={18} className={styles.chev} />
          </button>
          {section === "help" && (
            <div className={styles.panel}>
              <ul className={styles.help}>
                {HELP.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </div>
          )}

          <button
            type="button"
            className={styles.row}
            aria-expanded={section === "log"}
            onClick={() => toggle("log")}
          >
            <FileText size={19} />
            <span>Registro de la app</span>
            <ChevronDown size={18} className={styles.chev} />
          </button>
          {section === "log" && (
            <div className={styles.panel}>
              <p className={styles.logHint}>
                Lo que hizo la app (sin datos personales). Si algo falla, cópialo o mándale una captura a
                quien te pasó la app.
              </p>
              <pre className={styles.log}>{logText}</pre>
              <button type="button" className={styles.more} onClick={copyLog}>
                {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copiado" : "Copiar registro"}
              </button>
            </div>
          )}
        </div>

        <JJStudioCard appName="JJMusik" />

        <p className={styles.foot}>
          {built && <>Compilada el {built}</>}
          {APP_COMMIT && <> · {APP_COMMIT}</>}
          <br />
          Tu música, en su máxima calidad.
        </p>
      </SheetContent>
    </Sheet>
  );
};
