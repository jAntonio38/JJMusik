import { useEffect, useState } from "react";
import { Disc, ExternalLink, Loader2, Music, User } from "lucide-react";
import { Button } from "./Button";
import { fetchInfo, type InfoKind, type InfoResult } from "../helpers/trackInfo";
import type { Track } from "../helpers/usePlayer";
import styles from "./InfoPanel.module.css";

interface Props {
  track: Track | null;
  kind: InfoKind;
  onKind: (kind: InfoKind) => void;
}

const cache = new Map<string, InfoResult | null>();

const KINDS: { id: InfoKind; label: string; icon: React.ReactNode }[] = [
  { id: "song", label: "Canción", icon: <Music size={14} /> },
  { id: "album", label: "Álbum", icon: <Disc size={14} /> },
  { id: "artist", label: "Artista", icon: <User size={14} /> },
];

type State =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "done"; data: InfoResult | null };

export const InfoPanel = ({ track, kind, onKind }: Props) => {
  const [state, setState] = useState<State>({ status: "idle" });
  const [nonce, setNonce] = useState(0);

  const meta = track?.meta;
  const hasArtist = !!meta && !!meta.artist && meta.artist !== "Artista desconocido";
  const hasAlbum = !!meta?.album;
  const unavailable =
    (kind === "artist" && !hasArtist) || (kind === "album" && !hasAlbum);

  useEffect(() => {
    if (!meta || unavailable) {
      setState({ status: "idle" });
      return;
    }
    const key = `${kind}|${meta.artist}|${meta.title}|${meta.album}`;
    if (nonce === 0 && cache.has(key)) {
      setState({ status: "done", data: cache.get(key) ?? null });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    fetchInfo(kind, { title: meta.title, artist: meta.artist, album: meta.album })
      .then((data) => {
        cache.set(key, data);
        if (!cancelled) setState({ status: "done", data });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [meta, kind, unavailable, nonce]);

  const subject =
    kind === "song" ? meta?.title : kind === "album" ? meta?.album : meta?.artist;

  const searchTerm = !meta
    ? ""
    : kind === "song"
      ? `${hasArtist ? meta.artist : ""} ${meta.title}`.trim()
      : kind === "album"
        ? `${hasArtist ? meta.artist : ""} ${meta.album}`.trim()
        : meta.artist;
  const spotifyUrl = `https://open.spotify.com/search/${encodeURIComponent(searchTerm)}`;
  const appleSearchUrl = `https://music.apple.com/search?term=${encodeURIComponent(searchTerm)}`;
  const streamingLinks = (appleUrl?: string) => (
    <>
      <a href={appleUrl ?? appleSearchUrl} target="_blank" rel="noopener noreferrer">
        {appleUrl ? "Ver en Apple Music" : "Buscar en Apple Music"} <ExternalLink size={12} />
      </a>
      <a href={spotifyUrl} target="_blank" rel="noopener noreferrer">
        Buscar en Spotify <ExternalLink size={12} />
      </a>
    </>
  );

  let body: React.ReactNode;
  if (!track || !meta) {
    body = (
      <p className={styles.empty}>
        Toca el nombre de una canción, álbum o artista para ver su información.
      </p>
    );
  } else if (unavailable) {
    body = (
      <p className={styles.empty}>
        {kind === "artist"
          ? "Esta canción no trae artista en sus etiquetas."
          : "Esta canción no trae álbum en sus etiquetas."}
      </p>
    );
  } else if (state.status === "loading" || state.status === "idle") {
    body = (
      <p className={styles.empty}>
        <Loader2 size={18} className={styles.spin} /> Buscando información…
      </p>
    );
  } else if (state.status === "error") {
    body = (
      <div className={styles.empty}>
        <p>No pude consultar la información. Revisa tu conexión.</p>
        <Button size="sm" variant="outline" onClick={() => setNonce((n) => n + 1)}>
          Reintentar
        </Button>
      </div>
    );
  } else if (!state.data) {
    body = (
      <div className={styles.empty}>
        <p>No encontré información clara sobre «{subject}».</p>
        <div className={styles.links}>{streamingLinks()}</div>
      </div>
    );
  } else {
    const d = state.data;
    body = (
      <article className={styles.card}>
        <header className={styles.head}>
          {d.image && <img className={styles.image} src={d.image} alt="" />}
          <div className={styles.headText}>
            <h3>{d.title}</h3>
            {d.subtitle && <p className={styles.sub}>{d.subtitle}</p>}
            {d.tags.length > 0 && (
              <div className={styles.tags}>
                {d.tags.map((t) => (
                  <span key={t} className={styles.tag}>{t}</span>
                ))}
              </div>
            )}
          </div>
        </header>
        {d.extract && <p className={styles.extract}>{d.extract}</p>}
        <div className={styles.links}>
          {d.wikiUrl && (
            <a href={d.wikiUrl} target="_blank" rel="noopener noreferrer">
              Leer más en Wikipedia <ExternalLink size={12} />
            </a>
          )}
          {streamingLinks(d.storeUrl)}
        </div>
        {d.albums && (
          <section>
            <h4 className={styles.sectionTitle}>Discografía</h4>
            <ul className={styles.albums}>
              {d.albums.map((a, i) => (
                <li key={`${a.name}-${i}`} className={styles.album}>
                  {a.image ? <img src={a.image} alt="" /> : <span className={styles.noArt}><Disc size={18} /></span>}
                  <span className={styles.albumName}>{a.name}</span>
                  {a.year && <span className={styles.albumYear}>{a.year}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </article>
    );
  }

  return (
    <div className={styles.panel}>
      <div className={styles.kinds}>
        {KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            className={`${styles.kind} ${kind === k.id ? styles.kindOn : ""}`}
            onClick={() => onKind(k.id)}
          >
            {k.icon} {k.label}
          </button>
        ))}
      </div>
      <div className={styles.content}>{body}</div>
      <p className={styles.note}>
        Datos de Wikipedia y Apple Music. Solo se consultan cuando tocas un nombre.
      </p>
    </div>
  );
};