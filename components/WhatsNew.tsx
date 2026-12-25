// Novedades: sale una vez, al abrir la app después de actualizarla.
import { useEffect, useState } from "react";
import { Sparkles } from "lucide-react";
import { APP_VERSION, CHANGELOG } from "../app/version";
import { onBackButton } from "../app/nativeShell";
import { splitNote, unseenNotes, type Notes } from "../helpers/whatsNew";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import styles from "./WhatsNew.module.css";

const KEY = "jjmusik-version-vista";

/** Se decide una sola vez por arranque, antes de apuntar la versión nueva. */
let pending: Notes[] | null = null;
function take(): Notes[] {
  if (pending) return pending;
  try {
    // Sin nombre guardado es la primera vez que se abre: no hay nada «nuevo» que contar.
    pending = unseenNotes(CHANGELOG, APP_VERSION, localStorage.getItem(KEY), !localStorage.getItem("jjmusik-perfil"));
    if (APP_VERSION) localStorage.setItem(KEY, APP_VERSION);
  } catch {
    pending = [];
  }
  return pending;
}

export const WhatsNew = () => {
  const [list] = useState(take);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!list.length) return;
    // Espera a que termine la presentación, y a que no haya otra ventana abierta.
    const iv = window.setInterval(() => {
      if (document.querySelector(".jjs-splash, [role=dialog]")) return;
      window.clearInterval(iv);
      setOpen(true);
    }, 400);
    return () => window.clearInterval(iv);
  }, [list]);
  useEffect(() => (open ? onBackButton(() => setOpen(false)) : undefined), [open]);
  if (!list.length) return null;
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" hideClose className={styles.sheet} onOpenAutoFocus={(e) => e.preventDefault()}>
        <span className={styles.grab} aria-hidden="true" />
        <header className={styles.hero}>
          <span className={styles.badge} aria-hidden="true">
            <Sparkles size={26} />
          </span>
          <SheetTitle className={styles.title}>Novedades de JJMusik {list[0].version}</SheetTitle>
          <SheetDescription className={styles.sub}>Ya tienes la versión nueva. Esto es lo que trae:</SheetDescription>
        </header>
        <div className={styles.body}>
          {list.map((r, i) => (
            <section key={r.version}>
              {i > 0 && <h4>También en la {r.version}</h4>}
              <ul>
                {r.notes.map((n) => {
                  const [head, text] = splitNote(n);
                  return (
                    <li key={n}>
                      {head && <strong>{head}</strong>}
                      {text}
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
        <footer className={styles.foot}>
          <SheetClose className={styles.main}>¡Vamos a probarla!</SheetClose>
          <small>Puedes volver a leerlo tocando el logo de JJMusik.</small>
        </footer>
      </SheetContent>
    </Sheet>
  );
};
