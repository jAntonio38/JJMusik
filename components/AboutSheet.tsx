import { useState } from "react";
import { ChevronDown, FlaskConical, History, LifeBuoy, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { APP_BUILT, APP_COMMIT, APP_VERSION, CHANGELOG } from "../app/version";
import styles from "./AboutSheet.module.css";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const HELP = [
  "Mantén presionada una canción para ver sus opciones: reproducir a continuación, añadir a la cola, ver información y más.",
  "En el diseño Vinilo puedes girar el disco con el dedo para avanzar o retroceder.",
  "En la pestaña Visual puedes ajustar la sincronía si las figuras no van al golpe (útil con auriculares Bluetooth).",
  "Para que la música siga con la pantalla apagada, permite las notificaciones y la actividad en segundo plano de JJMusik.",
  "Si la app se cierra sola, al abrirla verás un informe: mándale una captura a quien te pasó la app.",
];

/** Ventana «Acerca de»: se abre al tocar el logo de JJMusik. */
export const AboutSheet = ({ open, onOpenChange }: Props) => {
  const [section, setSection] = useState<"changes" | "help" | null>(null);
  const toggle = (s: "changes" | "help") => setSection((cur) => (cur === s ? null : s));
  const version = APP_VERSION || "de desarrollo";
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
            <span className={styles.beta}>Beta</span>
          </p>
        </div>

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
              {CHANGELOG.map((r, i) => (
                <div key={r.version} className={styles.release}>
                  <p className={styles.relHead}>
                    Versión {r.version}
                    {i === 0 && r.version === APP_VERSION && <span className={styles.now}>Esta versión</span>}
                  </p>
                  <ul>
                    {r.notes.map((n) => (
                      <li key={n}>{n}</li>
                    ))}
                  </ul>
                </div>
              ))}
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
        </div>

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
