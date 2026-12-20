// Carpetas del teléfono guardadas en la app (solo en Android): lista, añadir, actualizar y quitar.
import { useEffect } from "react";
import { AlertTriangle, Folder, FolderPlus, RefreshCw, Trash2 } from "lucide-react";
import {
  addPhoneFolder,
  loadPhoneFolders,
  removePhoneFolder,
  rescanPhoneFolders,
  usePhoneFolders,
  type FolderPlayerApi,
} from "../app/phoneFolders";
import styles from "./PhoneFolderList.module.css";

interface Props {
  api: () => FolderPlayerApi;
}

export const PhoneFolderList = ({ api }: Props) => {
  const { folders, busy } = usePhoneFolders();

  useEffect(() => {
    void loadPhoneFolders();
  }, []);

  const countIn = (uri: string) =>
    api().tracks.filter((t) => t.id.startsWith(`carpeta:${uri}/document/`)).length;

  return (
    <section className={styles.box} aria-label="Carpetas del teléfono">
      <div className={styles.head}>
        <span className={styles.title}>Carpetas del teléfono</span>
        {folders.length > 0 && (
          <button
            type="button"
            className={styles.iconBtn}
            aria-label="Buscar canciones nuevas"
            disabled={busy}
            onClick={() => void rescanPhoneFolders(api)}
          >
            <RefreshCw size={16} className={busy ? styles.spin : undefined} />
          </button>
        )}
      </div>
      {folders.length === 0 ? (
        <p className={styles.hint}>
          Elige las carpetas donde guardas tu música. Se quedan en la app: al abrirla se
          revisan solas y aparecen las canciones nuevas. Los archivos no se copian.
        </p>
      ) : (
        <ul className={styles.list}>
          {folders.map((f) => {
            const n = countIn(f.uri);
            return (
              <li key={f.uri} className={styles.row}>
                <span className={`${styles.thumb} ${f.ok ? "" : styles.lost}`}>
                  {f.ok ? <Folder size={18} /> : <AlertTriangle size={18} />}
                </span>
                <span className={styles.text}>
                  <span className={styles.name}>{f.name}</span>
                  <span className={styles.sub}>
                    {f.ok ? `${n} canción${n === 1 ? "" : "es"}` : "Sin acceso: quítala y vuelve a añadirla"}
                  </span>
                </span>
                <button
                  type="button"
                  className={styles.iconBtn}
                  aria-label={`Quitar la carpeta ${f.name}`}
                  disabled={busy}
                  onClick={() => void removePhoneFolder(f, api)}
                >
                  <Trash2 size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" className={styles.add} disabled={busy} onClick={() => void addPhoneFolder(api)}>
        <FolderPlus size={16} /> Añadir carpeta
      </button>
    </section>
  );
};
