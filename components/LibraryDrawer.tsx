import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useProfile } from "../helpers/profile";
import { getMonth, monthKey, monthName } from "../helpers/listenHistory";
import {
  AlarmClock,
  LayoutGrid,
  ArchiveRestore,
  ArrowUpDown,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Disc3,
  Folder,
  FolderPlus,
  FolderTree,
  Guitar,
  Heart,
  ListMusic,
  ListOrdered,
  Mic,
  MicVocal,
  Music,
  Music2,
  PenLine,
  Pencil,
  Play,
  Plus,
  PlusCircle,
  Shuffle,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Scissors,
  Trophy,
  WandSparkles,
  X,
} from "lucide-react";
import { RadioTower } from "./RadioTower";
import { Sheet, SheetClose, SheetContent, SheetTitle, SheetDescription } from "./Sheet";
import { onBackButton } from "../app/nativeShell";
import { hasWidget, pinWidget } from "../app/widget";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import { SORT_OPTIONS, sortTracks } from "../helpers/sortTracks";
import { PhoneFolderList } from "./PhoneFolderList";
import { toast } from "../helpers/toast";
import { hasPhoneFolders } from "../app/phoneFolders";
import type { Player, Track } from "../helpers/usePlayer";
import { useSongMenu, type GoTo, type SongMenuExtra } from "./SongMenu";
import { useLongPress } from "../helpers/useLongPress";
import { AlphaIndex, firstOfLetter } from "./AlphaIndex";
import { findSuspects, requestNameFix } from "../helpers/tagRequests";
import { requestTrim } from "../helpers/trimRequests";
import { trimOf, useTrims, viewLength } from "../helpers/trims";
import styles from "./LibraryDrawer.module.css";

type Cat =
  | "all"
  | "folders"
  | "tree"
  | "albums"
  | "artists"
  | "albumArtists"
  | "genres"
  | "years"
  | "composers"
  | "playlists"
  | "radio"
  | "queue"
  | "mostPlayed"
  | "best"
  | "worst"
  | "recent"
  | "long";

type GroupCat = "folders" | "albums" | "artists" | "albumArtists" | "genres" | "years" | "composers";

type View =
  | { kind: "home" }
  | { kind: "cat"; cat: Cat }
  | { kind: "group"; cat: GroupCat | "playlists"; key: string; title: string }
  | { kind: "tree"; path: string[] };

const CATS: { id: Cat; label: string; icon: React.ReactNode; color: string }[] = [
  { id: "all", label: "Todas las canciones", icon: <Music2 size={22} />, color: "#6d7fd8" },
  { id: "folders", label: "Carpetas", icon: <Folder size={22} />, color: "#3b82d6" },
  { id: "tree", label: "Estructura de carpetas", icon: <FolderTree size={22} />, color: "#4f62e0" },
  { id: "albums", label: "Álbumes", icon: <Disc3 size={22} />, color: "#6655c9" },
  { id: "artists", label: "Artistas", icon: <Mic size={22} />, color: "#5d5a8f" },
  { id: "albumArtists", label: "Artistas del álbum", icon: <MicVocal size={22} />, color: "#6c6aa6" },
  { id: "genres", label: "Géneros", icon: <Guitar size={22} />, color: "#7b4a7f" },
  { id: "years", label: "Años", icon: <CalendarDays size={22} />, color: "#4a9fb5" },
  { id: "composers", label: "Compositores", icon: <PenLine size={22} />, color: "#2f7a52" },
  { id: "playlists", label: "Listas de reproducción", icon: <ListMusic size={22} />, color: "#8c4f4a" },
  { id: "radio", label: "Radio del mundo", icon: <RadioTower size={27} />, color: "#5fae7a" },
  { id: "queue", label: "Cola", icon: <ListOrdered size={22} />, color: "#8a8440" },
  { id: "mostPlayed", label: "Lo más reproducido", icon: <Trophy size={22} />, color: "#a27fc9" },
  { id: "best", label: "Mejor puntuado", icon: <ThumbsUp size={22} />, color: "#4f6d80" },
  { id: "worst", label: "Peor puntuado", icon: <ThumbsDown size={22} />, color: "#5b5b5b" },
  { id: "recent", label: "Agregado recientemente", icon: <PlusCircle size={22} />, color: "#4d6b47" },
  { id: "long", label: "Pistas largas", icon: <Clock3 size={22} />, color: "#5a46b0" },
];

/** La pantalla de inicio de la biblioteca, por secciones. */
const CAT_GROUPS: { title: string; ids: Cat[] }[] = [
  { title: "Tu música", ids: ["all", "folders", "albums", "artists", "albumArtists", "genres", "years", "composers", "tree"] },
  { title: "Listas y radio", ids: ["playlists", "queue", "radio"] },
  { title: "Para ti", ids: ["mostPlayed", "recent", "best", "worst", "long"] },
];

const fmtMinutes = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ""}`.trim());

const LONG_TRACK_SECONDS = 8 * 60;
/** Con menos canciones el índice A–Z no ayuda. */
const INDEX_FROM = 25;

const GROUP_INFO: Record<GroupCat, { none: string; of: (t: Track) => string | undefined }> = {
  folders: { none: "Sin carpeta", of: (t) => t.meta.folder },
  albums: { none: "Sin álbum", of: (t) => t.meta.album || undefined },
  artists: { none: "Artista desconocido", of: (t) => t.meta.artist },
  albumArtists: { none: "Artista desconocido", of: (t) => t.meta.albumArtist || t.meta.artist },
  genres: { none: "Sin género", of: (t) => t.meta.genre },
  years: { none: "Sin año", of: (t) => (t.meta.year ? String(t.meta.year) : undefined) },
  composers: { none: "Sin compositor", of: (t) => t.meta.composer },
};

interface Group {
  key: string;
  name: string;
  sub?: string;
  ids: string[];
  cover?: string;
}

const fmtTime = (s: number) =>
  !Number.isFinite(s) || s <= 0
    ? "–:––"
    : s >= 3600
      ? `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}`
      : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const lastSegment = (p: string) => p.split("/").filter(Boolean).pop() ?? p;

function buildGroups(tracks: Track[], cat: GroupCat): Group[] {
  const info = GROUP_INFO[cat];
  const map = new Map<string, Group>();
  for (const t of tracks) {
    const value = info.of(t)?.trim() ?? "";
    const key = cat === "albums" ? `${value}\u0000${t.meta.albumArtist || t.meta.artist}` : value;
    let g = map.get(key);
    if (!g) {
      g = {
        key,
        name: value ? (cat === "folders" ? lastSegment(value) : value) : info.none,
        sub:
          cat === "albums"
            ? t.meta.albumArtist || t.meta.artist
            : cat === "folders" && value
              ? value
              : undefined,
        ids: [],
      };
      map.set(key, g);
    }
    g.ids.push(t.id);
    if (!g.cover && t.coverUrl) g.cover = t.coverUrl;
  }
  const list = Array.from(map.values());
  const isNone = (g: Group) => g.key === "" || g.key.startsWith("\u0000");
  return list.sort((a, b) => {
    if (isNone(a) !== isNone(b)) return isNone(a) ? 1 : -1;
    if (cat === "years") return Number(b.name) - Number(a.name);
    return a.name.localeCompare(b.name, "es", { numeric: true, sensitivity: "base" });
  });
}

interface Props {
  player: Player;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Close the menu and show the play queue. */
  onShowQueue: () => void;
  /** Abre la biblioteca directo en el álbum o artista de una canción (desde su menú). */
  jump?: (GoTo & { n: number }) | null;
  /** Elegir una carpeta con música. */
  onAddFolder: () => void;
  /** Elegir canciones sueltas. */
  onAddFiles: () => void;
  /** Abrir «Tu resumen del mes». */
  onOpenSummary: () => void;
  /** Cambiar el nombre del perfil. */
  onEditName: () => void;
  onOpenRadio: () => void;
  /** Copia de seguridad. */
  onOpenBackup: () => void;
  onOpenAlarm: () => void;
}

export const LibraryDrawer = ({
  player,
  open,
  onOpenChange,
  onShowQueue,
  jump,
  onAddFolder,
  onAddFiles,
  onOpenSummary,
  onEditName,
  onOpenRadio,
  onOpenBackup,
  onOpenAlarm,
}: Props) => {
  const profile = useProfile();
  useTrims();
  // statsTick: se actualiza mientras escuchas.
  const monthMinutes = useMemo(
    () => Math.round((getMonth(monthKey())?.seconds ?? 0) / 60),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, player.statsTick],
  );
  const { tracks, playlists, favorites, ratings, stats, statsTick, queue, current } = player;
  const [stack, setStack] = useState<View[]>([{ kind: "home" }]);
  const openMenu = useSongMenu();
  const longPress = useLongPress();
  useEffect(() => {
    if (!jump) return;
    const g = buildGroups(player.tracks, jump.cat).find((x) => x.ids.includes(jump.trackId));
    if (!g) return;
    setStack([{ kind: "home" }, { kind: "cat", cat: jump.cat }, { kind: "group", cat: jump.cat, key: g.key, title: g.name }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.n]);
  const view = stack[stack.length - 1];
  // Cada sección recuerda por dónde iba al volver a ella.
  const bodyRef = useRef<HTMLDivElement>(null);
  const spots = useRef<number[]>([]);
  const push = (v: View) => {
    spots.current[stack.length - 1] = bodyRef.current?.scrollTop ?? 0;
    setStack((s) => [...s, v]);
  };
  const back = () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s));
  const seen = useRef(1);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = stack.length < seen.current ? (spots.current[stack.length - 1] ?? 0) : 0;
    seen.current = stack.length;
  }, [stack.length]);
  // Letras del índice de la lista que se ve (vacío: sin índice).
  let letters: Set<string> = new Set();

  // Botón "atrás" de Android: primero vuelve a la sección anterior; en el inicio, cierra el menú.
  const depth = stack.length;
  useEffect(() => {
    if (!open) return;
    return onBackButton(() => (depth > 1 ? back() : onOpenChange(false)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, depth]);

  // Deslizar hacia la izquierda cierra el menú.
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    swipe.current = { x: t.clientX, y: t.clientY };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (dx < -70 && Math.abs(dy) < Math.abs(dx) * 0.6) onOpenChange(false);
  };

  const byId = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);

  const groupCounts = useMemo(() => {
    const count = (cat: GroupCat) =>
      new Set(tracks.map((t) => GROUP_INFO[cat].of(t)?.trim() ?? "").filter(Boolean)).size;
    return {
      folders: count("folders"),
      albums: new Set(tracks.filter((t) => t.meta.album).map((t) => `${t.meta.album}\u0000${t.meta.albumArtist || t.meta.artist}`)).size,
      artists: count("artists"),
      albumArtists: count("albumArtists"),
      genres: count("genres"),
      years: count("years"),
      composers: count("composers"),
    } as Record<GroupCat, number>;
  }, [tracks]);

  // Smart lists
  const smart = useMemo(() => {
    const plays = (t: Track) => stats.tracks[t.id]?.plays ?? 0;
    const added = (t: Track, i: number) => t.meta.addedAt ?? i;
    return {
      all: tracks,
      mostPlayed: tracks.filter((t) => plays(t) > 0).sort((a, b) => plays(b) - plays(a)).slice(0, 100),
      best: tracks.filter((t) => (ratings[t.id] ?? 0) >= 4).sort((a, b) => ratings[b.id] - ratings[a.id]),
      worst: tracks.filter((t) => (ratings[t.id] ?? 0) > 0 && ratings[t.id] <= 2).sort((a, b) => ratings[a.id] - ratings[b.id]),
      recent: tracks
        .map((t, i) => ({ t, k: added(t, i) }))
        .sort((a, b) => b.k - a.k)
        .slice(0, 100)
        .map((x) => x.t),
      long: tracks.filter((t) => t.meta.duration >= LONG_TRACK_SECONDS).sort((a, b) => b.meta.duration - a.meta.duration),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tracks, ratings, stats, statsTick]);

  const suspects = useMemo(() => (open ? findSuspects(tracks) : []), [open, tracks]);

  const queuePos = current ? queue.findIndex((t) => t.id === current.id) + 1 : 0;

  const countFor = (cat: Cat): string | null => {
    switch (cat) {
      case "all": return String(tracks.length);
      case "folders":
      case "albums":
      case "artists":
      case "albumArtists":
      case "genres":
      case "years":
      case "composers":
        return groupCounts[cat] ? String(groupCounts[cat]) : null;
      case "playlists": return String(playlists.length + 1);
      case "radio": return player.savedStations.length ? String(player.savedStations.length) : null;
      case "queue": return queue.length ? `${queuePos}/${queue.length}` : null;
      case "mostPlayed":
      case "best":
      case "worst":
      case "recent":
      case "long":
        return smart[cat].length ? String(smart[cat].length) : null;
      default: return null;
    }
  };

  const openCat = (cat: Cat) => {
    if (cat === "queue") {
      onShowQueue();
      return;
    }
    if (cat === "tree") push({ kind: "tree", path: [] });
    else push({ kind: "cat", cat });
  };

  const play = (ids: string[], startId: string | null, name: string, shuffleAll = false) => {
    player.playFrom(ids, startId, name, shuffleAll);
    onOpenChange(false);
  };

  // ---------- pieces
  const renderSongList = (
    list: Track[],
    name: string,
    extra?: (t: Track) => React.ReactNode,
    menuExtra?: (t: Track) => SongMenuExtra | undefined,
    /** Texto por el que está ordenada, para el índice A–Z. */
    alpha?: (t: Track) => string,
  ) => {
    const ids = list.map((t) => t.id);
    if (list.length === 0) return <p className={styles.empty}>No hay canciones aquí todavía.</p>;
    const total = list.reduce((a, t) => a + (t.meta.duration || 0), 0);
    const marks = alpha && list.length >= INDEX_FROM ? firstOfLetter(list, alpha) : null;
    if (marks) letters = new Set(marks.values());
    return (
      <>
        <div className={styles.playRow}>
          <button type="button" className={styles.playAll} onClick={() => play(ids, null, name)}>
            <Play size={16} fill="currentColor" /> Reproducir
          </button>
          <button type="button" className={styles.shuffleAll} onClick={() => play(ids, null, name, true)}>
            <Shuffle size={16} /> Aleatorio
          </button>
          <span className={styles.total}>
            {list.length} · {fmtTime(total)}
          </span>
        </div>
        <ul className={styles.songs}>
          {list.map((t) => (
            <li key={t.id} data-letra={marks?.get(t)}>
              <button
                type="button"
                className={`${styles.song} ${current?.id === t.id ? styles.songOn : ""}`}
                {...longPress(() => openMenu(t, menuExtra?.(t)))}
                onClick={() => play(ids, t.id, name)}
              >
                <span className={styles.thumb}>
                  {t.coverUrl ? <img src={t.coverUrl} alt="" loading="lazy" decoding="async" /> : <Music size={16} />}
                </span>
                <span className={styles.songText}>
                  <span className={styles.songTitle}>{t.meta.title}</span>
                  <span className={styles.songSub}>
                    {t.meta.artist}
                    {extra && <> · {extra(t)}</>}
                  </span>
                </span>
                {favorites.includes(t.id) && <Heart size={13} className={styles.heart} fill="currentColor" />}
                <span className={styles.dur}>{fmtTime(viewLength(trimOf(t.id), t.meta.duration))}</span>
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  };

  const renderGroupList = (cat: GroupCat) => {
    const groups = buildGroups(tracks, cat);
    const phone = hasPhoneFolders();
    if (tracks.length === 0 && !(phone && cat === "folders")) {
      return <p className={styles.empty}>Tu biblioteca está vacía.</p>;
    }
    const albumLike = cat === "albums";
    const marks = cat !== "folders" && cat !== "years" && groups.length >= INDEX_FROM ? firstOfLetter(groups, (g) => g.name) : null;
    if (marks) letters = new Set(marks.values());
    return (
      <>
        {cat === "folders" && phone && <PhoneFolderList api={() => player} />}
        {cat === "folders" && !phone && groups.every((g) => g.key === "") && (
          <p className={styles.hint}>
            Las canciones añadidas una por una no guardan su carpeta. Usa el botón «Carpeta» para
            añadir música con su estructura de carpetas.
          </p>
        )}
        <ul className={albumLike ? styles.albumGrid : styles.groups}>
          {groups.map((g) => (
            <li key={g.key} data-letra={marks?.get(g)}>
              <button
                type="button"
                className={albumLike ? styles.album : styles.group}
                onClick={() => push({ kind: "group", cat, key: g.key, title: g.name })}
              >
                <span className={albumLike ? styles.albumCover : `${styles.thumb} ${cat === "artists" || cat === "albumArtists" || cat === "composers" ? styles.round : ""}`}>
                  {g.cover ? <img src={g.cover} alt="" /> : cat === "folders" ? <Folder size={18} /> : <Disc3 size={albumLike ? 30 : 18} />}
                </span>
                <span className={styles.songText}>
                  <span className={styles.songTitle}>{g.name}</span>
                  <span className={styles.songSub}>
                    {g.sub ? `${g.sub} · ` : ""}
                    {g.ids.length} canción{g.ids.length === 1 ? "" : "es"}
                  </span>
                </span>
                {!albumLike && <ChevronRight size={16} className={styles.chev} />}
              </button>
            </li>
          ))}
        </ul>
      </>
    );
  };

  const renderTree = (path: string[]) => {
    const here = path.join("/");
    const subs = new Map<string, number>();
    const songs: Track[] = [];
    let unfoldered = 0;
    for (const t of tracks) {
      const f = t.meta.folder ?? "";
      if (!f) {
        unfoldered += 1;
        continue;
      }
      if (f === here) songs.push(t);
      else if (here === "" || f.startsWith(`${here}/`)) {
        const rest = here ? f.slice(here.length + 1) : f;
        const seg = rest.split("/")[0];
        subs.set(seg, (subs.get(seg) ?? 0) + 1);
      }
    }
    const subList = Array.from(subs.entries()).sort((a, b) => a[0].localeCompare(b[0], "es", { numeric: true }));
    return (
      <>
        {path.length > 0 && (
          <div className={styles.crumbs}>
            <button type="button" onClick={() => push({ kind: "tree", path: [] })}>Inicio</button>
            {path.map((seg, i) => (
              <span key={i}>
                <ChevronRight size={12} />
                <button type="button" onClick={() => push({ kind: "tree", path: path.slice(0, i + 1) })}>{seg}</button>
              </span>
            ))}
          </div>
        )}
        <ul className={styles.groups}>
          {subList.map(([seg, n]) => (
            <li key={seg}>
              <button type="button" className={styles.group} onClick={() => push({ kind: "tree", path: [...path, seg] })}>
                <span className={styles.thumb}>
                  <Folder size={18} />
                </span>
                <span className={styles.songText}>
                  <span className={styles.songTitle}>{seg}</span>
                  <span className={styles.songSub}>{n} canción{n === 1 ? "" : "es"}</span>
                </span>
                <ChevronRight size={16} className={styles.chev} />
              </button>
            </li>
          ))}
          {path.length === 0 && unfoldered > 0 && (
            <li>
              <button
                type="button"
                className={styles.group}
                onClick={() => push({ kind: "group", cat: "folders", key: "", title: "Sin carpeta" })}
              >
                <span className={styles.thumb}>
                  <Music size={18} />
                </span>
                <span className={styles.songText}>
                  <span className={styles.songTitle}>Sin carpeta</span>
                  <span className={styles.songSub}>{unfoldered} canción{unfoldered === 1 ? "" : "es"}</span>
                </span>
                <ChevronRight size={16} className={styles.chev} />
              </button>
            </li>
          )}
        </ul>
        {songs.length > 0 && renderSongList(songs, path[path.length - 1] ?? "Carpeta")}
        {subList.length === 0 && songs.length === 0 && unfoldered === 0 && (
          <p className={styles.empty}>No hay carpetas todavía.</p>
        )}
      </>
    );
  };

  const renderPlaylists = () => (
    <ul className={styles.groups}>
      <li>
        <button
          type="button"
          className={styles.group}
          onClick={() => push({ kind: "group", cat: "playlists", key: "fav", title: "Favoritas" })}
        >
          <span className={styles.thumb} style={{ color: "#ff4d6d" }}>
            <Heart size={18} fill="currentColor" />
          </span>
          <span className={styles.songText}>
            <span className={styles.songTitle}>Favoritas</span>
            <span className={styles.songSub}>{favorites.length} canciones</span>
          </span>
          <ChevronRight size={16} className={styles.chev} />
        </button>
      </li>
      {playlists.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            className={styles.group}
            onClick={() => push({ kind: "group", cat: "playlists", key: p.id, title: p.name })}
          >
            <span className={styles.thumb}>
              {byId.get(p.trackIds[0])?.coverUrl ? <img src={byId.get(p.trackIds[0])?.coverUrl} alt="" /> : <ListMusic size={18} />}
            </span>
            <span className={styles.songText}>
              <span className={styles.songTitle}>{p.name}</span>
              <span className={styles.songSub}>{p.trackIds.length} canciones</span>
            </span>
            <ChevronRight size={16} className={styles.chev} />
          </button>
        </li>
      ))}
      {playlists.length === 0 && (
        <p className={styles.hint}>Crea listas desde la pestaña «Lista» con el botón «Nueva».</p>
      )}
    </ul>
  );

  // ---------- view body
  let title = "Biblioteca";
  let body: React.ReactNode = null;

  if (view.kind === "home") {
    body = (
      <>
      <section className={styles.profile}>
        <div className={styles.profileTop}>
          <span className={styles.avatar} aria-hidden="true">
            {(profile?.name ?? "?").trim().slice(0, 1).toUpperCase()}
          </span>
          <div className={styles.profileText}>
            <span className={styles.helloSmall}>Hola,</span>
            <span className={styles.helloName}>{profile?.name ?? "¡bienvenido!"}</span>
          </div>
          <button type="button" className={styles.editName} onClick={onEditName} aria-label="Cambiar tu nombre">
            <Pencil size={16} />
          </button>
        </div>
        <p className={styles.libStats}>
          {tracks.length.toLocaleString("es-MX")} {tracks.length === 1 ? "canción" : "canciones"}
          {groupCounts.artists ? ` · ${groupCounts.artists.toLocaleString("es-MX")} artistas` : ""}
          {groupCounts.albums ? ` · ${groupCounts.albums.toLocaleString("es-MX")} álbumes` : ""}
        </p>
        <button type="button" className={styles.summary} onClick={onOpenSummary}>
          <span className={styles.summaryIcon}>
            <Sparkles size={18} />
          </span>
          <span className={styles.summaryText}>
            <span className={styles.summaryTitle}>Tu resumen de {monthName(monthKey())}</span>
            <span className={styles.summarySub}>
              {monthMinutes > 0 ? `${fmtMinutes(monthMinutes)} escuchados este mes` : "Tus canciones, artistas y géneros del mes"}
            </span>
          </span>
          <ChevronRight size={18} className={styles.summaryChev} />
        </button>
      </section>

      <div className={styles.addRow}>
        <button type="button" className={`${styles.addBtn} ${styles.addBtnMain}`} onClick={onAddFiles}>
          <Plus size={18} /> Añadir música
        </button>
        <button type="button" className={styles.addBtn} onClick={onAddFolder} aria-label="Añadir carpeta">
          <FolderPlus size={18} /> Carpeta
        </button>
      </div>

      {CAT_GROUPS.map((g) => (
        <section key={g.title} className={styles.catSection}>
          <h3 className={styles.catHead}>{g.title}</h3>
          <ul className={styles.tiles}>
            {g.ids.map((id) => {
              const c = CATS.find((x) => x.id === id);
              if (!c) return null;
              const n = countFor(c.id);
              return (
                <li key={c.id} className={id === "all" ? styles.tileWide : undefined}>
                  <button
                    type="button"
                    className={styles.tile}
                    style={{ "--cat": c.color } as React.CSSProperties}
                    onClick={() => (c.id === "radio" ? onOpenRadio() : openCat(c.id))}
                  >
                    <span className={styles.tileIcon}>{c.id === "radio" ? <RadioTower size={27} onAir={player.radioState === "playing"} /> : c.icon}</span>
                    <span className={styles.tileText}>
                      <span className={styles.tileLabel}>{c.label}</span>
                      {n && <span className={styles.tileCount}>{n}</span>}
                    </span>
                    {c.id === "radio" && player.radioState !== "off" && <span className={styles.live}>EN VIVO</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      <section className={styles.catSection}>
        <h3 className={styles.catHead}>Herramientas</h3>
        <ul className={styles.tiles}>
          <li>
            <button type="button" className={styles.tile} style={{ "--cat": "#a06bd6" } as React.CSSProperties} onClick={() => requestNameFix(null)}>
              <span className={styles.tileIcon}><WandSparkles size={20} /></span>
              <span className={styles.tileText}>
                <span className={styles.tileLabel}>Arreglar nombres</span>
                {suspects.length > 0 && <span className={styles.tileCount}>{suspects.length}</span>}
              </span>
            </button>
          </li>
          <li>
            <button type="button" className={styles.tile} style={{ "--cat": "#3aa88a" } as React.CSSProperties} onClick={() => requestTrim(null)}>
              <span className={styles.tileIcon}><Scissors size={20} /></span>
              <span className={styles.tileText}>
                <span className={styles.tileLabel}>Quitar intros</span>
              </span>
            </button>
          </li>
          <li>
            <button type="button" className={styles.tile} style={{ "--cat": "#4c8fd6" } as React.CSSProperties} onClick={onOpenBackup}>
              <span className={styles.tileIcon}><ArchiveRestore size={20} /></span>
              <span className={styles.tileText}>
                <span className={styles.tileLabel}>Copia de seguridad</span>
              </span>
            </button>
          </li>
          <li>
            <button type="button" className={styles.tile} style={{ "--cat": "#e0793a" } as React.CSSProperties} onClick={onOpenAlarm}>
              <span className={styles.tileIcon}><AlarmClock size={20} /></span>
              <span className={styles.tileText}>
                <span className={styles.tileLabel}>Alarma</span>
              </span>
            </button>
          </li>
          {hasWidget && (
            <li>
              <button
                type="button"
                className={styles.tile}
                style={{ "--cat": "#d6428f" } as React.CSSProperties}
                onClick={() =>
                  void pinWidget().then((ok) => {
                    if (!ok) toast("Ponlo desde tu pantalla de inicio", { description: "Mantén presionado un espacio vacío, toca Widgets y busca JJMusik." });
                  })
                }
              >
                <span className={styles.tileIcon}><LayoutGrid size={20} /></span>
                <span className={styles.tileText}>
                  <span className={styles.tileLabel}>Poner el widget</span>
                </span>
              </button>
            </li>
          )}
        </ul>
      </section>
      </>
    );
  } else if (view.kind === "cat") {
    const cat = CATS.find((c) => c.id === view.cat);
    title = cat?.label ?? "";
    switch (view.cat) {
      case "all": {
        const sortLabel = SORT_OPTIONS.find((o) => o.id === player.sortMode)?.label ?? "";
        const sortedAll = sortTracks(smart.all, player.sortMode, (id) => stats.tracks[id]?.plays ?? 0);
        body = (
          <>
            <div className={styles.sortRow}>
              <Popover>
                <PopoverTrigger asChild>
                  <button type="button" className={styles.sortBtn} aria-label={`Ordenar: ${sortLabel}`}>
                    <ArrowUpDown size={14} /> {sortLabel}
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className={styles.sortPop}>
                  <strong className={styles.sortTitle}>Ordenar canciones</strong>
                  {SORT_OPTIONS.map((o) => (
                    <button key={o.id} type="button" className={styles.sortItem} onClick={() => player.setSortMode(o.id)}>
                      <span className={styles.sortCheck}>{player.sortMode === o.id && <Check size={14} />}</span>
                      {o.label}
                    </button>
                  ))}
                </PopoverContent>
              </Popover>
            </div>
            {suspects.length > 0 && (
              <button type="button" className={styles.fixRow} onClick={() => requestNameFix(null)}>
                <WandSparkles size={18} />
                <span>
                  {suspects.length} {suspects.length === 1 ? "canción con nombre" : "canciones con nombres"} de YouTube
                </span>
                <b>Revisar</b>
              </button>
            )}
            {renderSongList(
              sortedAll,
              "Todas las canciones",
              undefined,
              undefined,
              player.sortMode === "title"
                ? (t) => t.meta.title
                : player.sortMode === "artist"
                  ? (t) => t.meta.artist
                  : player.sortMode === "album"
                    ? (t) => t.meta.album
                    : undefined,
            )}
          </>
        );
        break;
      }
      case "mostPlayed":
        body = renderSongList(smart.mostPlayed, "Lo más reproducido", (t) => {
          const n = stats.tracks[t.id]?.plays ?? 0;
          return `${n} ${n === 1 ? "vez" : "veces"}`;
        });
        break;
      case "best":
      case "worst":
        body = (
          <>
            {smart[view.cat].length === 0 && (
              <p className={styles.hint}>
                Puntúa tus canciones con estrellas desde el reproductor. Aquí verás las de{" "}
                {view.cat === "best" ? "4 y 5" : "1 y 2"} estrellas.
              </p>
            )}
            {renderSongList(smart[view.cat], title, (t) => "★".repeat(ratings[t.id] ?? 0))}
          </>
        );
        break;
      case "recent":
        body = renderSongList(smart.recent, "Agregado recientemente", (t) =>
          t.meta.addedAt
            ? new Date(t.meta.addedAt).toLocaleDateString("es", { day: "numeric", month: "short" })
            : "",
        );
        break;
      case "long":
        body = (
          <>
            <p className={styles.hint}>Canciones de 8 minutos o más.</p>
            {renderSongList(smart.long, "Pistas largas")}
          </>
        );
        break;
      case "playlists":
        body = renderPlaylists();
        break;
      case "folders":
      case "albums":
      case "artists":
      case "albumArtists":
      case "genres":
      case "years":
      case "composers":
        body = renderGroupList(view.cat);
        break;
    }
  } else if (view.kind === "group") {
    title = view.title;
    let ids: string[];
    if (view.cat === "playlists") {
      ids = view.key === "fav" ? favorites : (playlists.find((p) => p.id === view.key)?.trackIds ?? []);
    } else {
      ids = buildGroups(tracks, view.cat).find((g) => g.key === view.key)?.ids ?? [];
    }
    const list = ids.map((id) => byId.get(id)).filter((t): t is Track => !!t);
    if (view.cat === "albums") {
      list.sort((a, b) => a.file.name.localeCompare(b.file.name, "es", { numeric: true }));
    }
    const pl = view.cat === "playlists" ? view.key : null;
    body = renderSongList(list, view.title, undefined, (t) =>
      pl === "fav"
        ? { remove: { label: "Quitar de favoritas", run: () => player.toggleFavorite(t.id) } }
        : pl
          ? { remove: { label: `Quitar de "${view.title}"`, run: () => player.toggleInPlaylist(pl, t.id) } }
          : undefined,
    );
  } else if (view.kind === "tree") {
    title = view.path.length ? view.path[view.path.length - 1] : "Estructura de carpetas";
    body = renderTree(view.path);
  }

  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setStack([{ kind: "home" }]);
      }}
    >
      <SheetContent side="left" className={styles.sheet} hideClose onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
        <div className={styles.head}>
          {stack.length > 1 && (
            <button type="button" className={styles.back} onClick={back} aria-label="Atrás">
              <ChevronLeft size={22} />
            </button>
          )}
          <SheetTitle className={`${styles.title} ${stack.length > 1 ? styles.titleSmall : ""}`}>{title}</SheetTitle>
          <SheetDescription className={styles.srOnly}>Explora tu música por secciones</SheetDescription>
          <SheetClose className={styles.close} aria-label="Cerrar menú">
            <X size={20} />
          </SheetClose>
        </div>
        <div className={styles.area}>
          <div ref={bodyRef} className={`${styles.body} ${letters.size ? styles.withIndex : ""}`}>
            {body}
          </div>
          {letters.size > 0 && <AlphaIndex has={letters} box={bodyRef} />}
        </div>
      </SheetContent>
    </Sheet>
  );
};
