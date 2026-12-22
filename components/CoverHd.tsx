// Mejorar la portada: un botón pequeño en la esquina de la portada (solo si se ve de baja calidad)
// y la hoja para buscarla en alta calidad en línea o mejorarla en el teléfono.
import { useEffect, useState } from "react";
import { Check, ImageUpscale, Loader2, RotateCcw, Sparkles, Wand2, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import {
  albumKey,
  downloadImage,
  enhanceLocally,
  HD_MIN,
  hdCoverUrl,
  imageSize,
  normalize,
  onCoverRequest,
  requestCoverHd,
  searchCovers,
  type CoverCandidate,
} from "../helpers/coverHd";
import { toast } from "../helpers/toast";
import type { Player, Track } from "../helpers/usePlayer";
import styles from "./CoverHd.module.css";

/** Tamaño de la portada actual (0 si no tiene). */
function useCoverSize(url?: string) {
  const [size, setSize] = useState<{ url?: string; w: number } | null>(null);
  useEffect(() => {
    let alive = true;
    if (!url) { setSize({ url, w: 0 }); return; }
    imageSize(url).then(
      (s) => alive && setSize({ url, w: Math.min(s.w, s.h) }),
      () => alive && setSize({ url, w: 0 }),
    );
    return () => { alive = false; };
  }, [url]);
  return size && size.url === url ? size.w : null;
}

/**
 * Botón en la esquina de la portada. Solo aparece cuando la portada falta o es pequeña
 * (menos de 1000 px) y no se ha mejorado ya; así no estorba en las portadas buenas.
 */
export function CoverHdButton({ track, className = "" }: { track: Track | null; className?: string }) {
  const w = useCoverSize(track?.coverUrl);
  if (!track || w === null || w >= HD_MIN || hdCoverUrl(track.meta)) return null;
  return (
    <button
      type="button"
      className={`${styles.badge} ${className}`}
      aria-label="Mejorar la calidad de la portada"
      title="Mejorar la calidad de la portada"
      // Que no cuente como deslizar la portada (cambiar de canción).
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onClick={(e) => { e.stopPropagation(); requestCoverHd(track.id); }}
    >
      <ImageUpscale size={16} strokeWidth={2.2} />
      <span>HD</span>
    </button>
  );
}

type Search = { s: "busy" } | { s: "done"; list: CoverCandidate[] } | { s: "error" };

/** Hoja «Mejorar portada». Se abre con requestCoverHd(id) desde el botón o el menú de la canción. */
export function CoverHdSheet({ player }: { player: Player }) {
  const [id, setId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState<Search>({ s: "busy" });
  const [pick, setPick] = useState<CoverCandidate | null>(null);
  const [saving, setSaving] = useState(false);
  const [local, setLocal] = useState<"idle" | "busy">("idle");
  const [broken, setBroken] = useState<Set<string>>(new Set());

  const track = id ? player.tracks.find((t) => t.id === id) ?? null : null;
  const key = track ? albumKey(track.meta) : "";
  const improved = !!track && !!hdCoverUrl(track.meta);
  const nowSize = useCoverSize(track?.coverUrl);
  // Tamaño real de la portada elegida (se mide al elegirla).
  const pickSize = useCoverSize(open ? pick?.url : undefined);
  const same = track ? player.tracks.filter((t) => albumKey(t.meta) === key).length : 0;

  const run = (t: Track) => {
    setSearch({ s: "busy" });
    setPick(null);
    setBroken(new Set());
    searchCovers(t.meta).then(
      (list) => { setSearch({ s: "done", list }); setPick(list[0] ?? null); },
      () => setSearch({ s: "error" }),
    );
  };

  useEffect(
    () =>
      onCoverRequest((tid) => {
        const t = player.tracks.find((x) => x.id === tid);
        if (!t) return;
        setId(tid);
        setOpen(true);
        setLocal("idle");
        run(t);
      }),
    [player.tracks],
  );

  const list = search.s === "done" ? search.list.filter((c) => !broken.has(c.id)) : [];

  const makeLocal = async () => {
    if (!track?.coverUrl) return;
    setLocal("busy");
    try {
      const blob = await enhanceLocally(track.coverUrl);
      const url = URL.createObjectURL(blob);
      const c: CoverCandidate = { id: "local", url, thumb: url, title: track.meta.album || track.meta.title, artist: track.meta.artist, source: "Teléfono", blob };
      setSearch((s) => ({ s: "done", list: [...(s.s === "done" ? s.list.filter((x) => x.id !== "local") : []), c] }));
      setPick(c);
    } catch {
      toast.error("No se pudo mejorar en el teléfono");
    } finally {
      setLocal("idle");
    }
  };

  const save = async () => {
    if (!pick || !track) return;
    setSaving(true);
    try {
      const raw = pick.blob ?? (await downloadImage(pick.url));
      const blob = await normalize(raw);
      await player.setAlbumCover(key, blob, pick.source);
      toast.success(same > 1 ? `Portada mejorada en ${same} canciones` : "Portada mejorada", { duration: 2200 });
      setOpen(false);
    } catch {
      toast.error("No se pudo descargar esa portada. Prueba con otra.");
    } finally {
      setSaving(false);
    }
  };

  const restore = async () => {
    if (!track) return;
    await player.setAlbumCover(key, null);
    toast.success("Se volvió a la portada original", { duration: 1800 });
    setOpen(false);
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="bottom" hideClose className={styles.sheet}>
        <span className={styles.grab} aria-hidden="true" />
        <SheetClose className={styles.close} aria-label="Cerrar">
          <X size={18} />
        </SheetClose>
        {track && (
          <>
            <div className={styles.head}>
              <span className={styles.now}>
                {track.coverUrl ? <img src={track.coverUrl} alt="" /> : <ImageUpscale size={22} />}
              </span>
              <div className={styles.headText}>
                <SheetTitle className={styles.title}>Mejorar portada</SheetTitle>
                <SheetDescription className={styles.sub}>
                  {track.meta.album || track.meta.title} · {track.meta.albumArtist || track.meta.artist}
                </SheetDescription>
                <span className={styles.size}>
                  {nowSize === null ? "…" : nowSize === 0 ? "Sin portada" : `Ahora: ${nowSize} × ${nowSize} px`}
                  {improved && <em className={styles.tag}><Sparkles size={11} /> Mejorada</em>}
                </span>
              </div>
            </div>

            {search.s === "busy" && (
              <p className={styles.state}><Loader2 size={18} className={styles.spin} /> Buscando la portada en alta calidad…</p>
            )}
            {search.s === "error" && (
              <div className={styles.state}>
                <span>No se pudo buscar. Revisa tu conexión a internet.</span>
                <button type="button" className={styles.ghost} onClick={() => run(track)}>Reintentar</button>
              </div>
            )}

            {search.s === "done" && list.length === 0 && (
              <p className={styles.state}>No encontramos esta portada en línea.</p>
            )}

            {list.length > 0 && (
              <div className={styles.grid} role="radiogroup" aria-label="Portadas encontradas">
                {list.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="radio"
                    aria-checked={pick?.id === c.id}
                    className={`${styles.cand} ${pick?.id === c.id ? styles.on : ""}`}
                    onClick={() => setPick(c)}
                  >
                    <img
                      src={c.thumb}
                      alt={`${c.title}, de ${c.artist}`}
                      loading="lazy"
                      onError={() => setBroken((b) => new Set(b).add(c.id))}
                    />
                    {pick?.id === c.id && <span className={styles.check}><Check size={14} strokeWidth={3} /></span>}
                    <span className={styles.label}>
                      <b>{c.source === "Teléfono" ? "Mejorada aquí" : c.source}</b>
                    </span>
                  </button>
                ))}
              </div>
            )}

            {search.s !== "busy" && track.coverUrl && !list.some((c) => c.id === "local") && (
              <button type="button" className={styles.ghost} onClick={makeLocal} disabled={local === "busy"}>
                {local === "busy" ? <Loader2 size={16} className={styles.spin} /> : <Wand2 size={16} />}
                Mejorar nitidez en el teléfono
              </button>
            )}

            {pick && (
              <p className={`${styles.pickInfo} ${pickSize !== null && nowSize !== null && pickSize > 0 && pickSize <= nowSize ? styles.warn : ""}`}>
                {pickSize === null
                  ? "Midiendo la portada elegida…"
                  : pickSize === 0
                    ? "No se pudo abrir esta portada. Prueba con otra."
                    : pickSize <= (nowSize ?? 0)
                      ? `Esta mide ${pickSize} × ${pickSize} px: no tiene más calidad que la tuya.`
                      : `Esta mide ${pickSize} × ${pickSize} px${nowSize ? ` (la tuya, ${nowSize})` : ""}.`}
              </p>
            )}

            <div className={styles.actions}>
              {improved && (
                <button type="button" className={styles.ghost} onClick={restore}>
                  <RotateCcw size={16} /> Volver a la original
                </button>
              )}
              <button type="button" className={styles.main} onClick={save} disabled={!pick || saving || pickSize === 0}>
                {saving ? <Loader2 size={16} className={styles.spin} /> : <Check size={16} />}
                {saving ? "Guardando…" : "Usar esta portada"}
              </button>
            </div>
            <p className={styles.note}>
              {same > 1 ? `Se usará en las ${same} canciones de este álbum. ` : ""}
              Se guarda solo en tu teléfono; tus archivos de música no cambian.
              {pick?.source === "Teléfono" ? " La mejora en el teléfono agranda y da nitidez, pero no inventa detalles." : ""}
            </p>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
