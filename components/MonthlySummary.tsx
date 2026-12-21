import { useEffect, useMemo, useState } from "react";
import { CalendarDays, Clock, Disc3, Music2, Repeat, Sparkles, X } from "lucide-react";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle } from "./Sheet";
import { useProfile } from "../helpers/profile";
import { historyMonths, markSummarySeen, monthKey, monthName, summarize } from "../helpers/listenHistory";
import type { usePlayer } from "../helpers/usePlayer";
import styles from "./MonthlySummary.module.css";

type Player = ReturnType<typeof usePlayer>;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Mes a mostrar al abrir (YYYY-MM); por defecto el actual. */
  month?: string | null;
  player: Player;
}

const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

function partOfDay(h: number) {
  if (h < 5) return "de madrugada";
  if (h < 12) return "por la mañana";
  if (h < 19) return "por la tarde";
  return "por la noche";
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const fmtNum = (n: number) => n.toLocaleString("es-MX");

function fmtTime(minutes: number) {
  if (minutes < 1) return "< 1 min";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** «Tu resumen de [mes]»: lo que más escuchaste, guardado solo en este teléfono. */
export const MonthlySummary = ({ open, onOpenChange, month, player }: Props) => {
  const profile = useProfile();
  const current = monthKey();
  const [sel, setSel] = useState(month ?? current);

  useEffect(() => {
    if (open) setSel(month ?? current);
  }, [open, month, current]);

  useEffect(() => {
    if (open && sel !== current) markSummarySeen(sel);
  }, [open, sel, current]);

  const months = useMemo(() => {
    const list = historyMonths();
    if (!list.includes(current)) list.unshift(current);
    return list;
    // statsTick: se recalcula al escuchar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, player.statsTick, current]);

  const sum = useMemo(
    () => (open ? summarize(sel) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, sel, player.statsTick],
  );

  const coverFor = (id: string, title: string, artist: string) => {
    const t =
      player.tracks.find((x) => x.id === id) ??
      player.tracks.find((x) => x.meta.title === title && x.meta.artist === artist);
    return t?.coverUrl;
  };

  const isNow = sel === current;
  const name = profile?.name;
  const hasData = !!sum && sum.minutes + sum.plays > 0;
  const maxArtist = sum?.topArtists[0]?.seconds || 1;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" hideClose className={styles.sheet}>
        <span className={styles.grab} aria-hidden="true" />
        <div className={styles.head}>
          <div className={styles.headText}>
            <SheetTitle className={styles.title}>Tu resumen de {monthName(sel)}</SheetTitle>
            <SheetDescription className={styles.desc}>
              {isNow ? "Lo que llevas escuchado este mes, hasta ahora." : `Lo que más sonó en ${monthName(sel, true)}.`}
            </SheetDescription>
          </div>
          <SheetClose className={styles.close} aria-label="Cerrar resumen">
            <X size={18} />
          </SheetClose>
        </div>

        {months.length > 1 && (
          <div className={styles.months} role="tablist" aria-label="Mes del resumen">
            {months.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={k === sel}
                className={`${styles.month} ${k === sel ? styles.monthOn : ""}`}
                onClick={() => setSel(k)}
              >
                {k === current ? "Este mes" : cap(monthName(k, k.slice(0, 4) !== current.slice(0, 4)))}
              </button>
            ))}
          </div>
        )}

        {!hasData || !sum ? (
          <div className={styles.empty}>
            <Sparkles size={28} />
            <strong>{name ? `${name}, aún` : "Aún"} no hay escuchas en {monthName(sel)}</strong>
            <span>
              Una canción cuenta cuando la escuchas al menos 30 segundos (o la mitad si es corta). Tu resumen se
              va armando solo.
            </span>
          </div>
        ) : (
          <>
            <section className={styles.hero}>
              <span className={styles.heroHello}>{name ? `${name}, escuchaste` : "Escuchaste"}</span>
              <span className={styles.heroBig}>{fmtNum(sum.minutes)}</span>
              <span className={styles.heroUnit}>minutos de música{isNow ? " este mes" : ""}</span>
              <div className={styles.heroStats}>
                <span>
                  <Music2 size={15} />
                  <b>{fmtNum(sum.distinct)}</b> canciones
                </span>
                <span>
                  <Repeat size={15} />
                  <b>{fmtNum(sum.plays)}</b> reproducciones
                </span>
                {sum.topWeekday !== null && (
                  <span>
                    <CalendarDays size={15} />
                    Tu día: <b>{WEEKDAYS[sum.topWeekday]}</b>
                  </span>
                )}
                {sum.topHour !== null && (
                  <span>
                    <Clock size={15} />
                    <b>{partOfDay(sum.topHour)}</b> ({sum.topHour}:00)
                  </span>
                )}
              </div>
            </section>

            <section className={styles.block}>
              <h3 className={styles.blockTitle}>Tus canciones más escuchadas</h3>
              <ol className={styles.songs}>
                {sum.topTracks.map((t, i) => {
                  const cover = coverFor(t.id, t.title, t.artist);
                  return (
                    <li key={t.id} className={`${styles.song} ${i === 0 ? styles.songTop : ""}`}>
                      <span className={styles.rank}>{i + 1}</span>
                      <span className={styles.cover}>
                        {cover ? <img src={cover} alt="" /> : <Disc3 size={20} />}
                      </span>
                      <span className={styles.songText}>
                        <span className={styles.songTitle}>{t.title}</span>
                        <span className={styles.songSub}>{t.artist || "Artista desconocido"}</span>
                      </span>
                      <span className={styles.songCount}>
                        {t.plays ? `${t.plays} ${t.plays === 1 ? "vez" : "veces"}` : fmtTime(Math.round(t.seconds / 60))}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>

            <section className={styles.block}>
              <h3 className={styles.blockTitle}>Tus artistas favoritos</h3>
              {sum.topArtists.length ? (
                <ol className={styles.artists}>
                  {sum.topArtists.map((a, i) => (
                    <li key={a.name} className={styles.artist}>
                      <span className={styles.artistRow}>
                        <span className={styles.artistName}>
                          <span className={styles.artistRank}>{i + 1}</span>
                          {a.name}
                        </span>
                        <span className={styles.artistTime}>{fmtTime(Math.round(a.seconds / 60))}</span>
                      </span>
                      <span className={styles.bar}>
                        <span style={{ width: `${Math.max(6, (a.seconds / maxArtist) * 100)}%` }} />
                      </span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className={styles.note}>Tus canciones no traen el nombre del artista en sus etiquetas.</p>
              )}
            </section>

            <section className={styles.block}>
              <h3 className={styles.blockTitle}>Tus géneros</h3>
              {sum.topGenres.length ? (
                <div className={styles.genres}>
                  {sum.topGenres.map((g, i) => (
                    <span key={g.name} className={`${styles.genre} ${i === 0 ? styles.genreTop : ""}`}>
                      {i === 0 && <Sparkles size={14} />}
                      {g.name}
                    </span>
                  ))}
                </div>
              ) : (
                <p className={styles.note}>Sin género en las etiquetas de tus canciones.</p>
              )}
            </section>

            <p className={styles.private}>Este resumen se calcula y se guarda solo en este teléfono.</p>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
};
