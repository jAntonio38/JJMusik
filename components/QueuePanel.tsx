import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlignLeft,
  ArrowUpDown,
  Check,
  Disc3,
  GripVertical,
  Heart,
  ListMusic,
  ListPlus,
  MoreVertical,
  Music,
  Pencil,
  Plus,
  Search,
  Trash2,
  User,
  X,
} from "lucide-react";
import { Button } from "./Button";
import { Input } from "./Input";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import { trimOf, useTrims, viewLength } from "../helpers/trims";
import type { Player, Track } from "../helpers/usePlayer";
import { useSongMenu } from "./SongMenu";
import { useLongPress } from "../helpers/useLongPress";
import styles from "./QueuePanel.module.css";
import { forgetAllPhoneFolders } from "../app/phoneFolders";
import { SORT_OPTIONS } from "../helpers/sortTracks";

const fmtTime = (s: number) => {
  if (!Number.isFinite(s) || s < 0) return "0:00";
  return `${Math.floor(s / 60)}:${Math.floor(s % 60).toString().padStart(2, "0")}`;
};

const isHiRes = (t: Track) =>
  t.meta.lossless &&
  ((t.meta.sampleRate ?? 0) > 48000 || (t.meta.bitDepth ?? 0) > 16);

type BrowseView = "songs" | "artists" | "albums";
type BrowseFilter = { kind: "artist" | "album"; value: string; artist?: string } | null;

interface Group {
  key: string;
  name: string;
  artist?: string;
  count: number;
  cover?: string;
}

interface QueuePanelProps {
  player: Player;
  /** Cambia cada vez que se toca la lupa de arriba: enfoca el buscador sobre toda la biblioteca. */
  searchSignal?: number;
}

export const QueuePanel = ({ player, searchSignal = 0 }: QueuePanelProps) => {
  const { tracks, queue, playlists, activeList, current, loading, favorites, sortMode } = player;
  const [query, setQuery] = useState("");
  useTrims();
  const [searchAll, setSearchAll] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!searchSignal) return;
    setSearchAll(true);
    setView("songs");
    setFilter(null);
    // Espera a que la hoja termine de abrirse para que salga el teclado.
    const t = window.setTimeout(() => searchRef.current?.focus(), 250);
    return () => window.clearTimeout(t);
  }, [searchSignal]);
  const sorted = sortMode !== "manual" && activeList !== "ctx";
  const openMenu = useSongMenu();
  const longPress = useLongPress();
  const upNext = useMemo(() => {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    return player.upNext.map((id) => byId.get(id)).filter((t): t is Track => !!t);
  }, [player.upNext, tracks]);
  const [view, setView] = useState<BrowseView>("songs");
  const [filter, setFilter] = useState<BrowseFilter>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [listEditor, setListEditor] = useState<"new" | "rename" | null>(null);
  const [listDraft, setListDraft] = useState("");

  const activePlaylist = playlists.find((p) => p.id === activeList) ?? null;
  const isFav = activeList === "fav";
  const isCtx = activeList === "ctx";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Desde la lupa: busca en toda la biblioteca, no solo en la lista que suena.
    let all = searchAll && q && activeList !== "all"
      ? tracks.map((t) => ({ t, i: -1 }))
      : queue.map((t, i) => ({ t, i }));
    if (filter?.kind === "artist") all = all.filter(({ t }) => t.meta.artist === filter.value);
    if (filter?.kind === "album") {
      all = all.filter(
        ({ t }) => t.meta.album === filter.value && (!filter.artist || t.meta.artist === filter.artist),
      );
    }
    if (!q) return all;
    return all.filter(({ t }) =>
      `${t.meta.title} ${t.meta.artist} ${t.meta.album}`.toLowerCase().includes(q),
    );
  }, [queue, query, filter, searchAll, tracks, activeList]);

  const groups = useMemo(() => {
    if (view === "songs") return [];
    const q = query.trim().toLowerCase();
    const map = new Map<string, Group>();
    for (const t of queue) {
      const name = view === "artists" ? t.meta.artist : t.meta.album || "Sin álbum";
      const key = view === "artists" ? name : `${name}\u0000${t.meta.artist}`;
      const g = map.get(key) ?? {
        key,
        name,
        artist: view === "albums" ? t.meta.artist : undefined,
        count: 0,
        cover: undefined,
      };
      g.count += 1;
      if (!g.cover && t.coverUrl) g.cover = t.coverUrl;
      map.set(key, g);
    }
    return Array.from(map.values())
      .filter((g) => !q || `${g.name} ${g.artist ?? ""}`.toLowerCase().includes(q))
      .sort((a, b) => a.name.localeCompare(b.name, "es", { numeric: true }));
  }, [queue, view, query]);

  const openGroup = (g: Group) => {
    setFilter(
      view === "artists"
        ? { kind: "artist", value: g.name }
        : { kind: "album", value: g.name === "Sin álbum" ? "" : g.name, artist: g.artist },
    );
    setView("songs");
    setQuery("");
  };

  // En el menú de la canción: quitarla de la lista que se está viendo.
  const menuExtra = (t: Track) =>
    isFav
      ? { remove: { label: "Quitar de favoritas", run: () => player.toggleFavorite(t.id) } }
      : isCtx
        ? { remove: { label: "Quitar de esta selección", run: () => player.removeFromContext(t.id) } }
        : activePlaylist
          ? { remove: { label: `Quitar de "${activePlaylist.name}"`, run: () => player.toggleInPlaylist(activePlaylist.id, t.id) } }
          : undefined;

  const submitListEditor = () => {
    const name = listDraft.trim();
    if (name) {
      if (listEditor === "new") {
        const id = player.createPlaylist(name);
        player.setActiveList(id);
      } else if (listEditor === "rename" && activePlaylist) {
        player.renamePlaylist(activePlaylist.id, name);
      }
    }
    setListEditor(null);
    setListDraft("");
  };

  const ordered = !query && !filter;
  const [showBefore, setShowBefore] = useState(false);
  // El orden real en que van a sonar (con el aleatorio, el sorteo), partiendo de la actual.
  const orderInfo = useMemo(() => {
    const pos = new Map(queue.map((t, i) => [t.id, i]));
    const list = player.playOrder.map((t) => ({ t, i: pos.get(t.id) ?? -1 }));
    const cur = current ? list.findIndex((x) => x.t.id === current.id) : -1;
    return {
      now: cur >= 0 ? list[cur] : null,
      after: cur >= 0 ? list.slice(cur + 1) : list,
      before: cur >= 0 ? list.slice(0, cur) : [],
    };
  }, [player.playOrder, queue, current]);

  const renderRow = ({ t, i }: { t: Track; i: number }) => (
          <li
            key={t.id}
            className={`${styles.row} ${t.id === current?.id ? styles.rowActive : ""} ${
              overIndex === i && dragIndex !== null && dragIndex !== i ? styles.rowOver : ""
            }`}
            draggable={!query && !filter && !sorted && !player.shuffle && i >= 0}
            onDragStart={(e) => {
              setDragIndex(i);
              e.dataTransfer.setData("text/plain", String(i));
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              if (dragIndex === null) return;
              e.preventDefault();
              setOverIndex(i);
            }}
            onDrop={(e) => {
              if (dragIndex === null) return;
              e.preventDefault();
              e.stopPropagation();
              player.moveTrack(dragIndex, i);
              setDragIndex(null);
              setOverIndex(null);
            }}
            onDragEnd={() => {
              setDragIndex(null);
              setOverIndex(null);
            }}
          >
            {!sorted && <GripVertical size={14} className={styles.grip} />}
            <button
              type="button"
              className={styles.rowMain}
              {...longPress(() => openMenu(t, menuExtra(t)))}
              onClick={() => {
                if (i < 0) player.setActiveList("all");
                void player.playTrack(t.id);
              }}
            >
              <span className={styles.rowCover}>
                {t.coverUrl ? <img src={t.coverUrl} alt="" /> : <Music size={16} />}
              </span>
              <span className={styles.rowText}>
                <span className={styles.rowTitle}>{t.meta.title}</span>
                <span className={styles.rowArtist}>{t.meta.artist}</span>
              </span>
              {t.meta.lyrics?.lines && (
                <AlignLeft size={13} className={styles.hasLyrics} aria-label="Con letra sincronizada" />
              )}
              <span className={`${styles.rowFmt} ${isHiRes(t) ? styles.rowFmtHi : ""}`}>{t.meta.codec}</span>
              <span className={styles.rowTime}>{t.meta.duration ? fmtTime(viewLength(trimOf(t.id), t.meta.duration)) : "–:––"}</span>
            </button>
            <button
              type="button"
              className={`${styles.rowBtn} ${favorites.includes(t.id) ? styles.favOn : ""}`}
              aria-label={favorites.includes(t.id) ? `Quitar ${t.meta.title} de favoritas` : `Añadir ${t.meta.title} a favoritas`}
              aria-pressed={favorites.includes(t.id)}
              onClick={() => player.toggleFavorite(t.id)}
            >
              <Heart size={14} fill={favorites.includes(t.id) ? "currentColor" : "none"} />
            </button>
            <button
              type="button"
              className={styles.rowBtn}
              aria-label={`Más opciones de ${t.meta.title}`}
              onClick={() => openMenu(t, menuExtra(t))}
            >
              <MoreVertical size={15} />
            </button>
            <button
              type="button"
              className={styles.rowBtn}
              aria-label={
                isFav
                  ? `Quitar ${t.meta.title} de favoritas`
                  : isCtx
                  ? `Quitar ${t.meta.title} de esta cola`
                  : activePlaylist
                  ? `Quitar ${t.meta.title} de la lista`
                  : `Quitar ${t.meta.title} de la biblioteca`
              }
              onClick={() =>
                isFav
                  ? player.toggleFavorite(t.id)
                  : isCtx
                  ? player.removeFromContext(t.id)
                  : activePlaylist
                  ? player.toggleInPlaylist(activePlaylist.id, t.id)
                  : player.removeTrack(t.id)
              }
            >
              <X size={14} />
            </button>
          </li>
  );

  return (
    <div className={styles.panel}>
      <div className={styles.listTabs}>
        <button
          type="button"
          className={`${styles.chip} ${activeList === "all" ? styles.chipOn : ""}`}
          onClick={() => {
            player.setActiveList("all");
            setFilter(null);
          }}
        >
          <ListMusic size={13} /> Biblioteca
        </button>
        <button
          type="button"
          className={`${styles.chip} ${isFav ? styles.chipOn : ""}`}
          onClick={() => {
            player.setActiveList("fav");
            setFilter(null);
          }}
        >
          <Heart size={13} /> Favoritas
        </button>
        {playlists.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`${styles.chip} ${activeList === p.id ? styles.chipOn : ""}`}
            onClick={() => {
              player.setActiveList(p.id);
              setFilter(null);
            }}
          >
            {p.name}
          </button>
        ))}
        {listEditor === "new" ? (
          <form
            className={styles.inlineForm}
            onSubmit={(e) => {
              e.preventDefault();
              submitListEditor();
            }}
          >
            <Input
              autoFocus
              value={listDraft}
              onChange={(e) => setListDraft(e.target.value)}
              onBlur={submitListEditor}
              placeholder="Nombre de la lista"
              aria-label="Nombre de la lista"
            />
          </form>
        ) : (
          <button
            type="button"
            className={styles.chip}
            onClick={() => {
              setListDraft("");
              setListEditor("new");
            }}
          >
            <Plus size={13} /> Nueva
          </button>
        )}
      </div>

      <div className={styles.head}>
        {listEditor === "rename" && activePlaylist ? (
          <form
            className={styles.inlineForm}
            onSubmit={(e) => {
              e.preventDefault();
              submitListEditor();
            }}
          >
            <Input
              autoFocus
              value={listDraft}
              onChange={(e) => setListDraft(e.target.value)}
              onBlur={submitListEditor}
              aria-label="Nuevo nombre"
            />
          </form>
        ) : (
          <h3>
            {player.activeListName}{" "}
            <span className={styles.count}>{queue.length}</span>
          </h3>
        )}
        {isFav || isCtx ? null : activePlaylist ? (
          <div className={styles.headBtns}>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Renombrar lista"
              onClick={() => {
                setListDraft(activePlaylist.name);
                setListEditor("rename");
              }}
            >
              <Pencil size={14} />
            </Button>
            <Button variant="ghost" size="sm" onClick={() => player.deletePlaylist(activePlaylist.id)}>
              <Trash2 size={14} /> Eliminar lista
            </Button>
          </div>
        ) : (
          <Button variant="ghost" size="sm" onClick={() => {
              player.clearLibrary();
              void forgetAllPhoneFolders();
            }}
            disabled={tracks.length === 0}>
            <Trash2 size={14} /> Vaciar
          </Button>
        )}
      </div>

      <div className={styles.searchRow}>
        <div className={styles.search}>
          <Search size={14} />
          <Input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              view === "artists"
                ? "Buscar artista…"
                : view === "albums"
                  ? "Buscar álbum…"
                  : searchAll && activeList !== "all"
                    ? "Buscar en toda la biblioteca…"
                    : "Buscar título, artista, álbum…"
            }
            aria-label="Buscar canciones"
            enterKeyHint="search"
          />
          {query && (
            <button type="button" className={styles.clearQuery} aria-label="Borrar búsqueda" onClick={() => setQuery("")}>
              <X size={14} />
            </button>
          )}
        </div>
        {activeList !== "ctx" && (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className={`${styles.sortBtn} ${sorted ? styles.sortOn : ""}`}
              aria-label={`Ordenar: ${SORT_OPTIONS.find((o) => o.id === sortMode)?.label}`}
            >
              <ArrowUpDown size={14} />
              <span>{SORT_OPTIONS.find((o) => o.id === sortMode)?.short}</span>
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className={styles.listPop}>
            <strong className={styles.popTitle}>Ordenar canciones</strong>
            {SORT_OPTIONS.map((o) => (
              <button key={o.id} type="button" className={styles.popItem} onClick={() => player.setSortMode(o.id)}>
                <span className={styles.popCheck}>{sortMode === o.id && <Check size={14} />}</span>
                {o.label}
              </button>
            ))}
            <small className={styles.muted}>Las canciones suenan en este orden.</small>
          </PopoverContent>
        </Popover>
        )}
      </div>

      <div className={styles.views} role="tablist" aria-label="Ver por">
        {(
          [
            ["songs", "Canciones", <Music key="s" size={13} />],
            ["artists", "Artistas", <User key="a" size={13} />],
            ["albums", "Álbumes", <Disc3 key="d" size={13} />],
          ] as [BrowseView, string, React.ReactNode][]
        ).map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={view === id}
            className={`${styles.viewBtn} ${view === id ? styles.viewOn : ""}`}
            onClick={() => {
              setView(id);
              if (id !== "songs") setFilter(null);
            }}
          >
            {icon} {label}
          </button>
        ))}
      </div>

      {filter && view === "songs" && (
        <div className={styles.filterPill}>
          {filter.kind === "artist" ? <User size={13} /> : <Disc3 size={13} />}
          <span>
            {filter.value || "Sin álbum"}
            {filter.kind === "album" && filter.artist ? ` · ${filter.artist}` : ""}
          </span>
          <button type="button" aria-label="Quitar filtro" onClick={() => setFilter(null)}>
            <X size={13} />
          </button>
        </div>
      )}

      {loading > 0 && (
        <p className={styles.loading}>Leyendo {loading} archivo{loading > 1 ? "s" : ""}…</p>
      )}

      {view === "artists" && (
        <ul className={styles.list}>
          {groups.map((g) => (
            <li key={g.key}>
              <button type="button" className={styles.groupRow} onClick={() => openGroup(g)}>
                <span className={`${styles.rowCover} ${styles.round}`}>
                  {g.cover ? <img src={g.cover} alt="" /> : <User size={16} />}
                </span>
                <span className={styles.rowText}>
                  <span className={styles.rowTitle}>{g.name}</span>
                  <span className={styles.rowArtist}>
                    {g.count} canción{g.count === 1 ? "" : "es"}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {groups.length === 0 && <li className={styles.noResults}>Sin resultados</li>}
        </ul>
      )}

      {view === "albums" && (
        <div className={styles.albumGrid}>
          {groups.map((g) => (
            <button key={g.key} type="button" className={styles.album} onClick={() => openGroup(g)}>
              <span className={styles.albumCover}>
                {g.cover ? <img src={g.cover} alt="" /> : <Disc3 size={28} />}
              </span>
              <span className={styles.rowTitle}>{g.name}</span>
              <span className={styles.rowArtist}>
                {g.artist} · {g.count}
              </span>
            </button>
          ))}
          {groups.length === 0 && <p className={styles.noResults}>Sin resultados</p>}
        </div>
      )}

      {view === "songs" && (
      <div className={styles.list}>
        {ordered ? (
          <>
            {orderInfo.now && (
              <>
                <p className={styles.sectionLabel}>Sonando ahora</p>
                <ul className={styles.sub}>{renderRow(orderInfo.now)}</ul>
              </>
            )}
            {upNext.length > 0 && (
              <section className={styles.upNext} aria-label="A continuación">
            <div className={styles.upNextHead}>
              <strong>A continuación</strong>
              <span className={styles.count}>{upNext.length}</span>
              <button type="button" className={styles.upNextClear} onClick={player.clearUpNext}>
                Limpiar
              </button>
            </div>
            <ul className={styles.sub}>
              {upNext.map((t) => (
                <li key={t.id} className={styles.row}>
                  <button
                    type="button"
                    className={styles.rowMain}
                    {...longPress(() => openMenu(t))}
                    onClick={() => {
                      player.removeFromUpNext(t.id);
                      void player.playTrack(t.id);
                    }}
                  >
                    <span className={styles.rowCover}>
                      {t.coverUrl ? <img src={t.coverUrl} alt="" /> : <Music size={16} />}
                    </span>
                    <span className={styles.rowText}>
                      <span className={styles.rowTitle}>{t.meta.title}</span>
                      <span className={styles.rowArtist}>{t.meta.artist}</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    className={styles.rowBtn}
                    aria-label={`Quitar ${t.meta.title} de la cola`}
                    onClick={() => player.removeFromUpNext(t.id)}
                  >
                    <X size={14} />
                  </button>
                </li>
              ))}
            </ul>
          </section>
            )}
            {orderInfo.after.length > 0 && (
              <p className={styles.sectionLabel}>
                {player.shuffle ? "Después · en aleatorio" : orderInfo.now ? "Después" : "En orden"}
                <span className={styles.count}>{orderInfo.after.length}</span>
              </p>
            )}
            <ul className={styles.sub}>{orderInfo.after.map(renderRow)}</ul>
            {orderInfo.before.length > 0 && (
              <>
                <button type="button" className={styles.beforeToggle} onClick={() => setShowBefore((v) => !v)}>
                  {showBefore ? "Ocultar" : "Ver"}{" "}
                  {player.repeat === "all" ? "las que vuelven a sonar al terminar" : "las que ya sonaron"} (
                  {orderInfo.before.length})
                </button>
                {showBefore && <ul className={`${styles.sub} ${styles.played}`}>{orderInfo.before.map(renderRow)}</ul>}
              </>
            )}
            <ul className={styles.sub}>
        {queue.length === 0 && activePlaylist && (
          <li className={styles.noResults}>
            Esta lista está vacía. Usa el botón <ListPlus size={13} /> de cualquier canción de la
            biblioteca para añadirla.
          </li>
        )}
        {queue.length === 0 && isFav && (
          <li className={styles.noResults}>
            Aún no tienes favoritas. Toca el <Heart size={13} /> de cualquier canción para guardarla aquí.
          </li>
        )}
            </ul>
          </>
        ) : (
          <ul className={styles.sub}>
            {filtered.map(renderRow)}
            {filtered.length === 0 && <li className={styles.noResults}>Sin resultados</li>}
          </ul>
        )}
      </div>
      )}
    </div>
  );
};