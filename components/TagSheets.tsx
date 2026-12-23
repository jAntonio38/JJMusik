// Editar etiquetas de una canción y arreglar nombres de YouTube. Los cambios viven solo en
// JJMusik: los archivos de música no se tocan.
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeftRight, Check, Globe, Loader2, Music, Pencil, RotateCcw, Sparkles, Square, WandSparkles, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { downloadImage, normalize, trimBars } from "../helpers/coverHd";
import { guessNames, UNKNOWN } from "../helpers/nameFix";
import { lookupSong, type SongMatch } from "../helpers/songLookup";
import { readTags, tagsOf, type Tags } from "../helpers/tagEdits";
import { findSuspects, knownArtists, onTagRequest, requestNameFix, skipFix } from "../helpers/tagRequests";
import { onBackButton } from "../app/nativeShell";
import { toast } from "../helpers/toast";
import type { Player, Track } from "../helpers/usePlayer";
import styles from "./TagSheets.module.css";

export const TagSheets = ({ player }: { player: Player }) => {
  const [editId, setEditId] = useState<string | null>(null);
  const [fixIds, setFixIds] = useState<string[] | null>(null);
  const [open, setOpen] = useState<"edit" | "fix" | null>(null);
  const tracksRef = useRef(player.tracks);
  tracksRef.current = player.tracks;

  useEffect(
    () =>
      onTagRequest((r) => {
        if (r.kind === "edit") {
          setEditId(r.id);
          setOpen("edit");
        } else {
          setFixIds(r.ids ?? findSuspects(tracksRef.current));
          setOpen("fix");
        }
      }),
    [],
  );

  useEffect(() => (open ? onBackButton(() => setOpen(null)) : undefined), [open]);

  const track = editId ? player.tracks.find((t) => t.id === editId) : undefined;
  return (
    <>
      <Sheet open={open === "edit"} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent side="bottom" hideClose className={styles.sheet}>
          {track && <EditForm key={track.id} track={track} player={player} onDone={() => setOpen(null)} />}
        </SheetContent>
      </Sheet>
      <Sheet open={open === "fix"} onOpenChange={(o) => !o && setOpen(null)}>
        <SheetContent side="bottom" hideClose className={`${styles.sheet} ${styles.tall}`}>
          {fixIds && <FixList key={fixIds.join("\u0001")} ids={fixIds} player={player} onDone={() => setOpen(null)} />}
        </SheetContent>
      </Sheet>
    </>
  );
};

const Head = ({ title, sub }: { title: string; sub: string }) => (
  <header className={styles.head}>
    <span className={styles.grab} aria-hidden="true" />
    <div className={styles.headRow}>
      <div>
        <SheetTitle className={styles.title}>{title}</SheetTitle>
        <SheetDescription className={styles.sub}>{sub}</SheetDescription>
      </div>
      <SheetClose className={styles.close} aria-label="Cerrar">
        <X size={18} />
      </SheetClose>
    </div>
  </header>
);

const uniq = (list: (string | undefined)[]) => [...new Set(list.filter((x): x is string => !!x && x !== UNKNOWN))].sort((a, b) => a.localeCompare(b, "es"));

const EditForm = ({ track, player, onDone }: { track: Track; player: Player; onDone: () => void }) => {
  const [f, setF] = useState({
    title: track.meta.title,
    artist: track.meta.artist === UNKNOWN ? "" : track.meta.artist,
    album: track.meta.album,
    genre: track.meta.genre ?? "",
    year: track.meta.year ? String(track.meta.year) : "",
  });
  const [busy, setBusy] = useState(false);
  const lists = useMemo(
    () => ({
      artist: uniq(player.tracks.map((t) => t.meta.artist)),
      album: uniq(player.tracks.map((t) => t.meta.album)),
      genre: uniq(player.tracks.map((t) => t.meta.genre)),
    }),
    [player.tracks],
  );
  const field = (k: keyof typeof f, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className={styles.field}>
      <span>{label}</span>
      <input
        value={f[k]}
        onChange={(e) => setF((p) => ({ ...p, [k]: e.target.value }))}
        list={k in lists ? `etiqueta-${k}` : undefined}
        autoComplete="off"
        {...extra}
      />
      {k in lists && (
        <datalist id={`etiqueta-${k}`}>
          {lists[k as keyof typeof lists].slice(0, 400).map((x) => (
            <option key={x} value={x} />
          ))}
        </datalist>
      )}
    </label>
  );
  const save = async (tags: Tags | null) => {
    setBusy(true);
    const ok = await player.editTags([{ id: track.id, tags }]);
    setBusy(false);
    if (ok) toast.success(tags ? "Etiquetas guardadas" : "Volvió a los datos del archivo", { duration: 1800 });
    else toast.error("No hay espacio para guardar el cambio", { description: "Se verá hasta que cierres la app." });
    onDone();
  };
  return (
    <form
      className={styles.form}
      onSubmit={(e) => {
        e.preventDefault();
        const moved = f.artist.trim() !== track.meta.artist || f.album.trim() !== track.meta.album;
        const tags = readTags({ ...f, albumArtist: moved ? undefined : track.meta.albumArtist });
        if (tags) void save(tags);
      }}
    >
      <Head title="Editar etiquetas" sub={track.file.name} />
      <div className={styles.body}>
        {field("title", "Título", { required: true })}
        {field("artist", "Artista", { placeholder: UNKNOWN })}
        {field("album", "Álbum", { placeholder: "Sin álbum" })}
        <div className={styles.two}>
          {field("genre", "Género")}
          {field("year", "Año", { inputMode: "numeric", maxLength: 4, pattern: "\\d{4}", title: "Cuatro números, por ejemplo 2019" })}
        </div>
        <button
          type="button"
          className={styles.wide}
          onClick={() => {
            onDone();
            requestNameFix([track.id]);
          }}
        >
          <WandSparkles size={17} /> Arreglar automáticamente
        </button>
        {track.original && (
          <button type="button" className={styles.wide} disabled={busy} onClick={() => void save(null)}>
            <RotateCcw size={17} /> Volver al original
            <small>{track.original.title}</small>
          </button>
        )}
        <p className={styles.note}>Se guarda solo en JJMusik. Tu archivo no cambia, así que en otras apps verás el nombre de antes.</p>
      </div>
      <footer className={styles.foot}>
        <button type="submit" className={styles.main} disabled={busy || !f.title.trim()}>
          <Check size={18} /> Guardar
        </button>
      </footer>
    </form>
  );
};

/* ---------- arreglar nombres */

type Net = "idle" | "busy" | "found" | "none" | "error";
interface Item {
  id: string;
  on: boolean;
  /** Propuesta actual. */
  tags: Tags;
  unsure: boolean;
  net: Net;
  match?: SongMatch;
  /** Portada sin las franjas negras. */
  trimmed?: { blob: Blob; url: string };
  editing?: boolean;
}

const FixList = ({ ids, player, onDone }: { ids: string[]; player: Player; onDone: () => void }) => {
  const byId = useMemo(() => new Map(player.tracks.map((t) => [t.id, t])), [player.tracks]);
  const [items, setItems] = useState<Item[]>(() => {
    const known = knownArtists(player.tracks);
    return ids.flatMap((id): Item[] => {
      const t = byId.get(id);
      if (!t) return [];
      const g = guessNames(t.meta, known, t.file.name);
      const base = tagsOf(t.meta);
      return [
        {
          id,
          on: true,
          tags: g.suspect ? { ...base, title: g.title, artist: g.artist, album: g.album, albumArtist: undefined } : base,
          unsure: g.unsure,
          net: "idle",
        },
      ];
    });
  });
  const single = ids.length === 1;
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const [saving, setSaving] = useState<number | null>(null);
  const stop = useRef(false);
  const alive = useRef(true);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const patch = (id: string, p: Partial<Item>) => alive.current && setItems((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));

  // Miniaturas de YouTube con franjas negras: se preparan recortadas, una por una.
  useEffect(() => {
    alive.current = true;
    const made: string[] = [];
    void (async () => {
      for (const it of itemsRef.current) {
        const cover = byId.get(it.id)?.meta.cover;
        if (!alive.current) return;
        if (!cover) continue;
        const blob = await trimBars(cover).catch(() => null);
        if (!blob || !alive.current) continue;
        const url = URL.createObjectURL(blob);
        made.push(url);
        patch(it.id, { trimmed: { blob, url } });
      }
    })();
    return () => {
      alive.current = false;
      stop.current = true;
      made.forEach((u) => URL.revokeObjectURL(u));
    };
    // Solo al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const search = async (only?: string) => {
    const list = itemsRef.current.filter((x) => (only ? x.id === only : x.on && x.net !== "found"));
    stop.current = false;
    let failures = 0;
    setRun({ done: 0, total: list.length });
    for (let i = 0; i < list.length; i++) {
      if (stop.current || !alive.current) break;
      const it = itemsRef.current.find((x) => x.id === list[i].id);
      if (!it) continue;
      patch(it.id, { net: "busy" });
      const secs = byId.get(it.id)?.meta.duration ?? 0;
      const t0 = Date.now();
      try {
        const m = await lookupSong(it.tags.title, it.tags.artist, secs, it.unsure);
        failures = 0;
        if (m) patch(it.id, { net: "found", match: m, unsure: false, tags: { ...it.tags, ...m.tags } });
        else patch(it.id, { net: "none" });
      } catch {
        patch(it.id, { net: "error" });
        if (++failures >= 3) {
          if (alive.current) toast.error("No pude buscar en internet", { description: "Revisa tu conexión. Los nombres limpios sí se pueden aplicar." });
          break;
        }
      }
      if (alive.current) setRun({ done: i + 1, total: list.length });
      // Los buscadores piden ir despacio.
      const wait = 1300 - (Date.now() - t0);
      if (i < list.length - 1 && wait > 0) await new Promise((r) => window.setTimeout(r, wait));
    }
    if (alive.current) setRun(null);
  };

  const apply = async () => {
    const list = itemsRef.current.filter((x) => x.on);
    stop.current = true;
    setSaving(0);
    const changes: Parameters<Player["editTags"]>[0] = [];
    for (let i = 0; i < list.length; i++) {
      const it = list[i];
      let cover: Blob | undefined;
      let coverSource = "";
      const url = it.match?.cover;
      if (url) {
        try {
          cover = await normalize(await downloadImage(url));
          coverSource = it.match!.source;
        } catch {
          // Sin esa portada: se queda la que hay (o la recortada).
        }
      }
      if (!cover && it.trimmed) {
        cover = it.trimmed.blob;
        coverSource = "Teléfono";
      }
      changes.push({ id: it.id, tags: readTags(it.tags), cover, coverSource });
      setSaving(i + 1);
    }
    const ok = await player.editTags(changes);
    setSaving(null);
    if (ok) toast.success(changes.length === 1 ? "Canción arreglada" : `${changes.length} canciones arregladas`, { duration: 2200 });
    else toast.error("No hay espacio para guardar los cambios");
    onDone();
  };

  const chosen = items.filter((x) => x.on).length;
  if (items.length === 0)
    return (
      <div className={styles.form}>
        <Head title="Arreglar canciones" sub="Nombres de YouTube" />
        <div className={styles.none}>
          <Sparkles size={26} />
          <p>Todas tus canciones tienen buen nombre.</p>
          <small>Si ves alguna mal, mantenla presionada y elige «Editar etiquetas».</small>
        </div>
      </div>
    );

  return (
    <div className={styles.form}>
      <Head
        title={single ? "Arreglar canción" : "Arreglar canciones"}
        sub={single ? "Revisa cómo quedaría antes de aceptar" : `${items.length} con nombres de YouTube. Revisa cómo quedarían.`}
      />
      <div className={styles.netRow}>
        {run ? (
          <button type="button" className={styles.wide} onClick={() => (stop.current = true)}>
            <Loader2 size={17} className={styles.spin} /> Buscando {Math.min(run.done + 1, run.total)} de {run.total}
            <small>
              <Square size={11} fill="currentColor" /> Parar
            </small>
          </button>
        ) : (
          <button type="button" className={styles.wide} disabled={saving !== null || chosen === 0} onClick={() => void search()}>
            <Globe size={17} /> Buscar álbum y portada en internet
          </button>
        )}
        <p className={styles.note}>Se envían solo el título y el artista a iTunes y MusicBrainz.</p>
      </div>
      <ul className={styles.cards}>
        {items.map((it) => {
          const t = byId.get(it.id);
          if (!t) return null;
          const art = it.match?.thumb ?? it.trimmed?.url ?? t.coverUrl;
          return (
            <li key={it.id} className={`${styles.card} ${it.on ? "" : styles.off}`}>
              <div className={styles.cardTop}>
                <span className={styles.art}>
                  <Music size={18} />
                  {art && <img src={art} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />}
                </span>
                <div className={styles.text}>
                  <p className={styles.before}>
                    <span className={styles.sr}>Antes: </span>
                    {t.meta.title} · {t.meta.artist}
                  </p>
                  <p className={styles.after}>
                    <span className={styles.sr}>Después: </span>
                    <strong>{it.tags.title}</strong>
                    <span>{[it.tags.artist, it.tags.album, it.tags.year].filter(Boolean).join(" · ")}</span>
                  </p>
                </div>
                {!single && (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={it.on}
                    aria-label={`Arreglar ${it.tags.title}`}
                    className={`${styles.check} ${it.on ? styles.checkOn : ""}`}
                    onClick={() => patch(it.id, { on: !it.on })}
                  >
                    {it.on && <Check size={16} strokeWidth={3} />}
                  </button>
                )}
              </div>
              {(it.net !== "idle" || it.unsure) && (
                <p className={`${styles.state} ${it.net === "found" ? styles.good : ""}`}>
                  {it.net === "busy"
                    ? "Buscando…"
                    : it.net === "found"
                      ? `Encontrada en ${it.match?.source}`
                      : it.net === "none"
                        ? "No apareció en internet: solo se limpia el nombre"
                        : it.net === "error"
                          ? "No se pudo buscar"
                          : "¿Está al revés? Toca «Invertir»"}
                </p>
              )}
              {it.editing && (
                <div className={styles.inline}>
                  {(["title", "artist", "album"] as const).map((k) => (
                    <label key={k} className={styles.field}>
                      <span>{{ title: "Título", artist: "Artista", album: "Álbum" }[k]}</span>
                      <input value={it.tags[k]} onChange={(e) => patch(it.id, { tags: { ...it.tags, [k]: e.target.value }, unsure: false })} />
                    </label>
                  ))}
                </div>
              )}
              <div className={styles.tools}>
                <button
                  type="button"
                  disabled={it.tags.artist === UNKNOWN}
                  onClick={() =>
                    patch(it.id, {
                      tags: { ...it.tags, title: it.tags.artist, artist: it.tags.title, album: "", albumArtist: undefined },
                      match: undefined,
                      net: "idle",
                      unsure: false,
                    })
                  }
                >
                  <ArrowLeftRight size={14} /> Invertir
                </button>
                <button type="button" aria-pressed={!!it.editing} onClick={() => patch(it.id, { editing: !it.editing })}>
                  <Pencil size={14} /> Editar
                </button>
                {!single && (
                  <button
                    type="button"
                    onClick={() => {
                      skipFix(it.id);
                      setItems((l) => l.filter((x) => x.id !== it.id));
                    }}
                  >
                    <X size={14} /> Está bien así
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      <footer className={styles.foot}>
        <button type="button" className={styles.main} disabled={chosen === 0 || saving !== null || !!run} onClick={() => void apply()}>
          {saving !== null ? <Loader2 size={18} className={styles.spin} /> : <Check size={18} />}
          {saving !== null
            ? chosen > 1
              ? `Guardando ${saving} de ${chosen}…`
              : "Guardando…"
            : single
              ? "Aplicar"
              : `Arreglar ${chosen} ${chosen === 1 ? "canción" : "canciones"}`}
        </button>
        <p className={styles.note}>Se guarda solo en JJMusik y puedes volver al original cuando quieras.</p>
      </footer>
    </div>
  );
};
