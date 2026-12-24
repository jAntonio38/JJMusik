// Menú de una canción: se abre al mantener presionada cualquier canción de una lista
// (o con el botón "···" del reproductor). Opciones de siempre: reproducir siguiente,
// añadir a la cola, favorita, listas, ir al álbum/artista, información y quitar.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  Blend,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Disc3,
  Heart,
  ImageUpscale,
  Info,
  ListEnd,
  ListPlus,
  ListStart,
  MoreHorizontal,
  Mic,
  Music,
  Pencil,
  Play,
  Plus,
  Check,
  Shuffle,
  Timer,
  Scissors,
  Trash2,
  WandSparkles,
  X,
} from "lucide-react";
import { toast } from "../helpers/toast";
import { requestCoverHd } from "../helpers/coverHd";
import { requestNameFix, requestTagEdit } from "../helpers/tagRequests";
import { requestTrim } from "../helpers/trimRequests";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { StarRating } from "./StarRating";
import { RATES, SLEEP_OPTIONS, sleepLabel } from "../helpers/playOptions";
import { onBackButton } from "../app/nativeShell";
import { CROSSFADE_OPTIONS, type Player, type Track } from "../helpers/usePlayer";
import styles from "./SongMenu.module.css";

export interface SongMenuExtra {
  /** Quitar la canción de la lista en la que aparece (favoritas, una lista, la selección…). */
  remove?: { label: string; run: () => void };
  /** Abierto desde el reproductor: incluye velocidad, temporizador y transición. */
  player?: boolean;
  /** Abrir directo en uno de esos ajustes. */
  view?: "rate" | "sleep" | "fade";
}

type Open = (track: Track, extra?: SongMenuExtra) => void;

const SongMenuContext = createContext<Open>(() => undefined);

/** Abre el menú de una canción desde cualquier lista. */
export const useSongMenu = () => useContext(SongMenuContext);

export type GoTo = { cat: "albums" | "artists"; trackId: string };

interface ProviderProps {
  player: Player;
  /** Abre la biblioteca en el álbum o el artista de la canción. */
  onGoTo: (to: GoTo) => void;
  children: React.ReactNode;
}

const fmtTime = (s: number) => {
  if (!Number.isFinite(s) || s <= 0) return "–:––";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = Math.floor(s % 60).toString().padStart(2, "0");
  return h ? `${h}:${m.toString().padStart(2, "0")}:${sec}` : `${m}:${sec}`;
};

const fmtSize = (b: number) =>
  b >= 1024 * 1024 * 1024
    ? `${(b / 1024 / 1024 / 1024).toFixed(2)} GB`
    : `${(b / 1024 / 1024).toFixed(1)} MB`;

const channelsLabel = (n?: number) =>
  !n ? null : n === 1 ? "Mono" : n === 2 ? "Estéreo" : `${n} canales`;

export const SongMenuProvider = ({ player, onGoTo, children }: ProviderProps) => {
  const [state, setState] = useState<{ track: Track; extra?: SongMenuExtra } | null>(null);
  const [view, setView] = useState<"main" | "lists" | "info" | "rate" | "sleep" | "fade">("main");
  const [open, setOpen] = useState(false);
  const [newList, setNewList] = useState("");

  const show = useCallback<Open>((track, extra) => {
    setState({ track, extra });
    setView(extra?.view ?? "main");
    setNewList("");
    setOpen(true);
  }, []);

  // La canción con sus datos al día (favorita, puntuación…).
  const track = state ? (player.tracks.find((t) => t.id === state.track.id) ?? state.track) : null;
  const close = () => setOpen(false);
  // Botón Atrás del teléfono: vuelve al menú o lo cierra (y no lo que haya detrás).
  const direct = !!state?.extra?.view;
  useEffect(() => {
    if (!open) return;
    return onBackButton(() => (view !== "main" && !direct ? setView("main") : setOpen(false)));
  }, [open, view, direct]);
  const done = (msg?: string) => {
    close();
    if (msg) toast.success(msg, { duration: 1800 });
  };

  const isFav = !!track && player.favorites.includes(track.id);
  const isCurrent = !!track && player.current?.id === track.id;
  const stats = track ? player.stats.tracks[track.id] : undefined;
  const hasAlbum = !!track?.meta.album;
  const hasArtist = !!track && !!track.meta.artist && track.meta.artist !== "Artista desconocido";

  const info = useMemo(() => {
    if (!track) return [];
    const m = track.meta;
    const rows: [string, string | null | undefined][] = [
      ["Título", m.title],
      ["Artista", m.artist],
      ["Álbum", m.album || null],
      ["Artista del álbum", m.albumArtist && m.albumArtist !== m.artist ? m.albumArtist : null],
      ["Género", m.genre],
      ["Año", m.year ? String(m.year) : null],
      ["Compositor", m.composer],
      ["Duración", fmtTime(m.duration)],
      ["Formato", m.dolby ? `${m.codec} · ${m.dolby}` : m.codec],
      ["Frecuencia", m.sampleRate ? `${(m.sampleRate / 1000).toFixed(1)} kHz` : null],
      ["Profundidad", m.bitDepth ? `${m.bitDepth} bits` : null],
      ["Tasa de bits", m.bitrate ? `${Math.round(m.bitrate / 1000)} kbps` : null],
      ["Canales", channelsLabel(m.channels)],
      ["Tamaño", track.file.size > 0 ? fmtSize(track.file.size) : null],
      ["Archivo", track.file.name],
      ["Carpeta", m.folder],
      ["Reproducciones", stats?.plays ? String(stats.plays) : "0"],
      ["Añadida", m.addedAt ? new Date(m.addedAt).toLocaleDateString("es") : null],
    ];
    return rows.filter((r): r is [string, string] => !!r[1]);
  }, [track, stats]);

  const sameArtist = () =>
    track ? player.tracks.filter((t) => t.meta.artist === track.meta.artist) : [];

  return (
    <SongMenuContext.Provider value={show}>
      {children}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" hideClose className={styles.sheet}>
          {track && (
            <>
              <div className={styles.head}>
                <span className={styles.grab} aria-hidden="true" />
                <div className={styles.song}>
                  {view !== "main" && !direct ? (
                    <button type="button" className={styles.back} aria-label="Atrás" onClick={() => setView("main")}>
                      <ChevronLeft size={20} />
                    </button>
                  ) : (
                    <span className={styles.cover}>
                      {track.coverUrl ? <img src={track.coverUrl} alt="" /> : <Music size={20} />}
                    </span>
                  )}
                  <span className={styles.songText}>
                    <SheetTitle className={styles.title}>
                      {{ main: track.meta.title, lists: "Añadir a lista", info: "Información", rate: "Velocidad", sleep: "Temporizador", fade: "Transición" }[view]}
                    </SheetTitle>
                    <SheetDescription className={styles.sub}>
                      {view === "main"
                        ? [track.meta.artist, track.meta.album].filter(Boolean).join(" · ")
                        : track.meta.title}
                    </SheetDescription>
                  </span>
                  <button type="button" className={styles.close} aria-label="Cerrar" onClick={close}>
                    <X size={18} />
                  </button>
                </div>
              </div>

              {view === "main" && (
                <div className={styles.body}>
                  <div className={styles.quick}>
                    <button
                      type="button"
                      className={styles.quickBtn}
                      onClick={() => {
                        player.playNextTrack(track.id);
                        done("Sonará después de esta");
                      }}
                      disabled={isCurrent}
                    >
                      <ListStart size={20} />
                      <span>Reproducir siguiente</span>
                    </button>
                    <button
                      type="button"
                      className={styles.quickBtn}
                      onClick={() => {
                        player.addToUpNext(track.id);
                        done("Añadida a la cola");
                      }}
                      disabled={isCurrent}
                    >
                      <ListEnd size={20} />
                      <span>Añadir a la cola</span>
                    </button>
                    <button
                      type="button"
                      className={`${styles.quickBtn} ${isFav ? styles.favOn : ""}`}
                      aria-pressed={isFav}
                      onClick={() => player.toggleFavorite(track.id)}
                    >
                      <Heart size={20} fill={isFav ? "currentColor" : "none"} />
                      <span>{isFav ? "Favorita" : "Me gusta"}</span>
                    </button>
                  </div>

                  <div className={styles.rating}>
                    <span>Tu puntuación</span>
                    <StarRating
                      value={player.ratings[track.id] ?? 0}
                      onChange={(n) => player.setRating(track.id, n)}
                      size={20}
                    />
                  </div>

                  {state?.extra?.player && (
                    <ul className={`${styles.list} ${styles.playback}`}>
                      {(
                        [
                          ["rate", <Gauge key="r" size={18} />, "Velocidad", `${player.rate}×`, player.rate !== 1],
                          [
                            "sleep",
                            <Timer key="s" size={18} />,
                            "Temporizador",
                            player.sleepActive ? sleepLabel(player.sleepLeft, player.sleepAtTrackEnd) : "Apagado",
                            player.sleepActive,
                          ],
                          ["fade", <Blend key="f" size={18} />, "Transición", player.crossfade ? `${player.crossfade} s` : "Apagada", player.crossfade > 0],
                        ] as const
                      ).map(([id, icon, label, value, on]) => (
                        <li key={id}>
                          <button type="button" className={styles.item} onClick={() => setView(id)}>
                            {icon} <span className={styles.itemText}>{label}</span>
                            <small className={on ? styles.valueOn : undefined}>{value}</small>
                            <ChevronRight size={16} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}

                  <ul className={styles.list}>
                    {!isCurrent && (
                      <li>
                        <button
                          type="button"
                          className={styles.item}
                          onClick={() => {
                            void player.playTrack(track.id);
                            close();
                          }}
                        >
                          <Play size={18} /> Reproducir ahora
                        </button>
                      </li>
                    )}
                    <li>
                      <button type="button" className={styles.item} onClick={() => setView("lists")}>
                        <ListPlus size={18} /> Añadir a lista…
                      </button>
                    </li>
                    {hasAlbum && (
                      <li>
                        <button
                          type="button"
                          className={styles.item}
                          onClick={() => {
                            close();
                            onGoTo({ cat: "albums", trackId: track.id });
                          }}
                        >
                          <Disc3 size={18} /> Ir al álbum
                        </button>
                      </li>
                    )}
                    {hasArtist && (
                      <li>
                        <button
                          type="button"
                          className={styles.item}
                          onClick={() => {
                            close();
                            onGoTo({ cat: "artists", trackId: track.id });
                          }}
                        >
                          <Mic size={18} /> Ir al artista
                        </button>
                      </li>
                    )}
                    {hasArtist && sameArtist().length > 1 && (
                      <li>
                        <button
                          type="button"
                          className={styles.item}
                          onClick={() => {
                            const ids = sameArtist().map((t) => t.id);
                            player.playFrom(ids, track.id, `Mezcla de ${track.meta.artist}`, true);
                            done(`Mezcla de ${track.meta.artist}`);
                          }}
                        >
                          <Shuffle size={18} /> Mezcla del artista
                        </button>
                      </li>
                    )}
                    <li>
                      <button
                        type="button"
                        className={styles.item}
                        onClick={() => {
                          close();
                          requestTagEdit(track.id);
                        }}
                      >
                        <Pencil size={18} /> Editar etiquetas
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        className={styles.item}
                        onClick={() => {
                          close();
                          requestNameFix([track.id]);
                        }}
                      >
                        <WandSparkles size={18} /> Arreglar nombre (YouTube)
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        className={styles.item}
                        onClick={() => {
                          close();
                          requestTrim([track.id]);
                        }}
                      >
                        <Scissors size={18} /> Quitar lo que sobra
                      </button>
                    </li>
                    <li>
                      <button
                        type="button"
                        className={styles.item}
                        onClick={() => {
                          close();
                          requestCoverHd(track.id);
                        }}
                      >
                        <ImageUpscale size={18} /> Mejorar portada
                      </button>
                    </li>
                    <li>
                      <button type="button" className={styles.item} onClick={() => setView("info")}>
                        <Info size={18} /> Información de la canción
                      </button>
                    </li>
                    {state?.extra?.remove && (
                      <li>
                        <button
                          type="button"
                          className={styles.item}
                          onClick={() => {
                            state.extra?.remove?.run();
                            close();
                          }}
                        >
                          <X size={18} /> {state.extra.remove.label}
                        </button>
                      </li>
                    )}
                    <li>
                      <button
                        type="button"
                        className={`${styles.item} ${styles.danger}`}
                        onClick={() => {
                          player.removeTrack(track.id);
                          done("Quitada de la biblioteca");
                        }}
                      >
                        <Trash2 size={18} /> Quitar de la biblioteca
                      </button>
                    </li>
                  </ul>
                  <p className={styles.note}>Quitarla de la biblioteca no borra el archivo del teléfono.</p>
                </div>
              )}

              {(view === "rate" || view === "sleep" || view === "fade") && (
                <div className={styles.body}>
                  <ul className={styles.list} role="radiogroup" aria-label={{ rate: "Velocidad", sleep: "Temporizador", fade: "Transición" }[view]}>
                    {(view === "rate"
                      ? RATES.map((r) => ({ key: String(r), label: r === 1 ? "1× · Normal" : `${r}×`, on: player.rate === r, run: () => player.setRate(r) }))
                      : view === "fade"
                        ? CROSSFADE_OPTIONS.map((s) => ({ key: String(s), label: s ? `${s} segundos` : "Apagada", on: player.crossfade === s, run: () => player.setCrossfade(s) }))
                        : [
                            { key: "off", label: "Apagado", on: !player.sleepActive, run: () => player.setSleep(null) },
                            ...SLEEP_OPTIONS.map((o) => ({
                              key: String(o.value),
                              label: o.label,
                              on: o.value === "track" && player.sleepAtTrackEnd,
                              run: () => player.setSleep(o.value),
                            })),
                          ]
                    ).map((o) => (
                      <li key={o.key}>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={o.on}
                          className={styles.item}
                          onClick={() => {
                            o.run();
                            close();
                          }}
                        >
                          <span className={`${styles.check} ${styles.dot} ${o.on ? styles.checkOn : ""}`}>{o.on && <Check size={14} />}</span>
                          <span className={styles.itemText}>{o.label}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  <p className={styles.note}>
                    {view === "rate"
                      ? "El tono de la voz no cambia."
                      : view === "fade"
                        ? "El final de una canción se funde con el inicio de la siguiente."
                        : player.sleepActive && !player.sleepAtTrackEnd
                          ? `Quedan ${sleepLabel(player.sleepLeft, false)}. Elige otro tiempo para cambiarlo.`
                          : "El volumen baja poco a poco los últimos segundos. También apaga la radio."}
                  </p>
                </div>
              )}

              {view === "lists" && (
                <div className={styles.body}>
                  <ul className={styles.list}>
                    {player.playlists.length === 0 && (
                      <li className={styles.note}>Aún no tienes listas. Crea una aquí abajo.</li>
                    )}
                    {player.playlists.map((p) => {
                      const inList = p.trackIds.includes(track.id);
                      return (
                        <li key={p.id}>
                          <button
                            type="button"
                            className={styles.item}
                            aria-pressed={inList}
                            onClick={() => player.toggleInPlaylist(p.id, track.id)}
                          >
                            <span className={`${styles.check} ${inList ? styles.checkOn : ""}`}>
                              {inList && <Check size={14} />}
                            </span>
                            <span className={styles.itemText}>{p.name}</span>
                            <small>{p.trackIds.length}</small>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  <form
                    className={styles.newList}
                    onSubmit={(e) => {
                      e.preventDefault();
                      const name = newList.trim();
                      if (!name) return;
                      player.createPlaylist(name, track.id);
                      setNewList("");
                      toast.success(`Lista "${name}" creada`, { duration: 1800 });
                    }}
                  >
                    <input
                      value={newList}
                      onChange={(e) => setNewList(e.target.value)}
                      placeholder="Nueva lista…"
                      aria-label="Nombre de la nueva lista"
                    />
                    <button type="submit" aria-label="Crear lista" disabled={!newList.trim()}>
                      <Plus size={16} />
                    </button>
                  </form>
                </div>
              )}

              {view === "info" && (
                <div className={styles.body}>
                  <dl className={styles.info}>
                    {info.map(([k, v]) => (
                      <div key={k}>
                        <dt>{k}</dt>
                        <dd>{v}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
            </>
          )}
        </SheetContent>
      </Sheet>
    </SongMenuContext.Provider>
  );
};

/** Botón "···" que abre el menú de una canción (p. ej. la que suena). */
export const SongMenuButton = ({
  track,
  className,
  size = 18,
  extra,
}: {
  track: Track;
  className?: string;
  size?: number;
  extra?: SongMenuExtra;
}) => {
  const open = useSongMenu();
  return (
    <button
      type="button"
      className={`${styles.moreBtn} ${className ?? ""}`}
      aria-label="Opciones de la canción"
      onClick={() => open(track, extra)}
    >
      <MoreHorizontal size={size} />
    </button>
  );
};
