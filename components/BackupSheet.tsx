import { useEffect, useRef, useState } from "react";
import { Check, Download, FileUp, Loader2, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { onBackButton } from "../app/nativeShell";
import { saveTextFile } from "../app/phoneFolders";
import { buildBackup, matchSongs, parseBackup, restoreSettings, type Backup } from "../helpers/backup";
import { dayKey, type Player } from "../helpers/usePlayer";
import { toast } from "../helpers/toast";
import styles from "./BackupSheet.module.css";

const n = (x: number, one: string, many: string) => `${x.toLocaleString("es-MX")} ${x === 1 ? one : many}`;

const summary = (b: Backup): string[] =>
  [
    b.playlists.length && n(b.playlists.length, "lista", "listas"),
    b.favorites.length && n(b.favorites.length, "favorita", "favoritas"),
    Object.keys(b.ratings).length && n(Object.keys(b.ratings).length, "canción puntuada", "canciones puntuadas"),
    Object.keys(b.tags).length && n(Object.keys(b.tags).length, "canción con etiquetas editadas", "canciones con etiquetas editadas"),
    Object.keys(b.trims).length && n(Object.keys(b.trims).length, "canción recortada", "canciones recortadas"),
    b.stations.length && n(b.stations.length, "emisora", "emisoras"),
    Object.keys(b.history).length && `historial de ${n(Object.keys(b.history).length, "mes", "meses")}`,
  ].filter((x): x is string => !!x);

/** Guardar y recuperar listas, favoritas, emisoras, etiquetas editadas y ajustes. */
export const BackupSheet = ({ player, open, onOpenChange }: { player: Player; open: boolean; onOpenChange: (o: boolean) => void }) => {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<Backup | null>(null);
  const [withSettings, setWithSettings] = useState(false);

  const close = (o: boolean) => {
    onOpenChange(o);
    if (!o) setFound(null);
  };

  useEffect(() => {
    if (!open) return;
    return onBackButton(() => (found ? setFound(null) : onOpenChange(false)));
  }, [open, found, onOpenChange]);

  const save = async () => {
    setBusy(true);
    try {
      const b = buildBackup(player);
      const ok = await saveTextFile(`JJMusik-copia-${dayKey()}.json`, JSON.stringify(b));
      if (ok) toast.success("Copia guardada", { description: "Consérvala en un lugar seguro, como Drive o tu computadora." });
    } catch (e) {
      toast.error("No se pudo guardar la copia", { description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  const read = async (file: File) => {
    try {
      setFound(parseBackup(await file.text()));
      setWithSettings(false);
    } catch (e) {
      toast.error(
        e instanceof Error && e.message === "nueva" ? "Esta copia es de una versión más nueva de JJMusik" : "Ese archivo no es una copia de JJMusik",
        { description: e instanceof Error && e.message === "nueva" ? "Actualiza la app e inténtalo de nuevo." : "Busca uno que se llame JJMusik-copia-…" },
      );
    }
  };

  const restore = () => {
    if (!found) return;
    const r = player.importBackup(found);
    const extra = r.missing
      ? `Faltan ${n(r.missing, "canción", "canciones")}: cuando añadas esa música, se colocará sola.`
      : r.found
        ? `Se reconocieron ${n(r.found, "canción", "canciones")}.`
        : undefined;
    toast.success("Copia restaurada", { description: extra, duration: 5000 });
    if (withSettings) {
      // Los ajustes se leen al abrir: se espera a que se guarde lo demás y se recarga.
      window.setTimeout(() => {
        restoreSettings(found);
        window.location.reload();
      }, 900);
    }
    close(false);
  };

  const list = found ? summary(found) : [];
  const songs = found ? Object.keys(found.songs) : [];
  const known = found ? matchSongs(found.songs, songs, player.tracks).size : 0;

  return (
    <Sheet open={open} onOpenChange={close}>
      <SheetContent side="bottom" hideClose className={styles.sheet}>
        <span className={styles.grab} aria-hidden="true" />
        <SheetClose className={styles.close} aria-label="Cerrar">
          <X size={18} />
        </SheetClose>
        <SheetTitle className={styles.title}>{found ? "Restaurar copia" : "Copia de seguridad"}</SheetTitle>
        {!found ? (
          <>
            <SheetDescription className={styles.text}>
              Guarda en un archivo tus listas, favoritas, puntuaciones, emisoras, etiquetas editadas, historial y ajustes. Sirve si
              cambias de teléfono o desinstalas la app.
            </SheetDescription>
            <button type="button" className={styles.main} disabled={busy} onClick={() => void save()}>
              {busy ? <Loader2 size={19} className={styles.spin} /> : <Download size={19} />} Guardar copia
            </button>
            <button type="button" className={styles.second} onClick={() => input.current?.click()}>
              <FileUp size={19} /> Restaurar una copia
            </button>
            <p className={styles.note}>No incluye la música ni las portadas mejoradas. El archivo se queda contigo: JJMusik no lo envía a ningún lado.</p>
          </>
        ) : (
          <>
            <SheetDescription className={styles.text}>
              {found.date ? `Del ${new Date(found.date).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" })}. ` : ""}
              Se suma a lo que ya tienes; no se borra nada.
            </SheetDescription>
            <ul className={styles.list}>
              {list.length ? list.map((x) => (
                <li key={x}>
                  <Check size={16} /> {x}
                </li>
              )) : <li>La copia está vacía.</li>}
            </ul>
            {songs.length > known && (
              <p className={styles.note}>
                {n(songs.length - known, "canción de la copia no está", "canciones de la copia no están")} en este teléfono. Cuando añadas esa música, se
                colocará sola en sus listas.
              </p>
            )}
            {Object.keys(found.settings).length > 0 && (
              <label className={styles.opt}>
                <input type="checkbox" checked={withSettings} onChange={(e) => setWithSettings(e.target.checked)} />
                <span>
                  También mis ajustes
                  <small>Tema, diseño, volumen y ecualizador. La app se reinicia.</small>
                </span>
              </label>
            )}
            <button type="button" className={styles.main} onClick={restore}>
              <Check size={19} /> Restaurar
            </button>
            <button type="button" className={styles.second} onClick={() => setFound(null)}>
              Cancelar
            </button>
          </>
        )}
        <input
          ref={input}
          type="file"
          accept="application/json,.json,text/plain,application/octet-stream"
          hidden
          aria-label="Archivo de la copia"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void read(f);
          }}
        />
      </SheetContent>
    </Sheet>
  );
};
