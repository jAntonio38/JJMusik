import { useMemo } from "react";
import { Clock, Flame, Headphones, Heart, Music, RotateCcw, Trophy, User } from "lucide-react";
import { Button } from "./Button";
import { dayKey, type Player } from "../helpers/usePlayer";
import styles from "./StatsPanel.module.css";

const DAY_LABELS = ["Do", "Lu", "Ma", "Mi", "Ju", "Vi", "Sá"];

const fmtLong = (secs: number) => {
  const s = Math.round(secs);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h} h ${m % 60} min`;
};

export const StatsPanel = ({ player }: { player: Player }) => {
  const { stats, statsTick, tracks, favorites } = player;

  const data = useMemo(() => {
    const entries = Object.entries(stats.tracks);
    const totalSecs = entries.reduce((a, [, e]) => a + e.seconds, 0);
    const plays = entries.reduce((a, [, e]) => a + e.plays, 0);
    const topSongs = entries
      .filter(([, e]) => e.plays > 0 || e.seconds > 20)
      .sort((a, b) => b[1].plays - a[1].plays || b[1].seconds - a[1].seconds)
      .slice(0, 5);
    const byArtist = new Map<string, { plays: number; seconds: number }>();
    for (const [, e] of entries) {
      const key = e.artist || "Artista desconocido";
      const cur = byArtist.get(key) ?? { plays: 0, seconds: 0 };
      cur.plays += e.plays;
      cur.seconds += e.seconds;
      byArtist.set(key, cur);
    }
    const topArtists = Array.from(byArtist.entries())
      .filter(([, v]) => v.seconds > 20)
      .sort((a, b) => b[1].seconds - a[1].seconds)
      .slice(0, 5);
    const week: { label: string; secs: number; today: boolean }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      week.push({ label: DAY_LABELS[d.getDay()], secs: stats.days[dayKey(d)] ?? 0, today: i === 0 });
    }
    // Days in a row with some listening, ending today (or yesterday).
    let streak = 0;
    for (let i = 0; i < 400; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      if ((stats.days[dayKey(d)] ?? 0) >= 60) streak += 1;
      else if (i > 0) break;
    }
    return { totalSecs, plays, topSongs, topArtists, week, streak, today: week[6].secs };
    // statsTick changes whenever the (mutable) stats are saved.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, statsTick]);

  const maxDay = Math.max(60, ...data.week.map((d) => d.secs));
  const maxArtist = data.topArtists[0]?.[1].seconds ?? 1;
  const empty = data.totalSecs < 5;

  return (
    <div className={styles.panel}>
      <div className={styles.tiles}>
        <div className={styles.tile}>
          <Clock size={16} />
          <strong>{fmtLong(data.totalSecs)}</strong>
          <span>Tiempo escuchado</span>
        </div>
        <div className={styles.tile}>
          <Headphones size={16} />
          <strong>{data.plays}</strong>
          <span>Reproducciones</span>
        </div>
        <div className={styles.tile}>
          <Flame size={16} />
          <strong>
            {data.streak} día{data.streak === 1 ? "" : "s"}
          </strong>
          <span>Racha seguida</span>
        </div>
        <div className={styles.tile}>
          <Heart size={16} />
          <strong>{favorites.length}</strong>
          <span>Favoritas</span>
        </div>
      </div>

      <section className={styles.section}>
        <h4>
          Últimos 7 días <small>Hoy: {fmtLong(data.today)}</small>
        </h4>
        <div className={styles.week}>
          {data.week.map((d, i) => (
            <div key={i} className={styles.day} title={fmtLong(d.secs)}>
              <div className={styles.dayTrack}>
                <div
                  className={`${styles.dayBar} ${d.today ? styles.dayToday : ""}`}
                  style={{ height: `${Math.max(3, (d.secs / maxDay) * 100)}%` }}
                />
              </div>
              <span>{d.label}</span>
            </div>
          ))}
        </div>
      </section>

      {empty ? (
        <p className={styles.empty}>
          Escucha un poco de música y aquí verás tus canciones y artistas más escuchados.
        </p>
      ) : (
        <>
          <section className={styles.section}>
            <h4>
              <Trophy size={14} /> Tus canciones más escuchadas
            </h4>
            <ol className={styles.list}>
              {data.topSongs.map(([id, e], i) => {
                const t = tracks.find((x) => x.id === id);
                return (
                  <li key={id}>
                    <button
                      type="button"
                      className={styles.song}
                      disabled={!t}
                      onClick={() => t && void player.playTrack(t.id)}
                      title={t ? "Reproducir" : "Ya no está en tu biblioteca"}
                    >
                      <span className={styles.rank}>{i + 1}</span>
                      <span className={styles.cover}>
                        {t?.coverUrl ? <img src={t.coverUrl} alt="" /> : <Music size={14} />}
                      </span>
                      <span className={styles.songText}>
                        <span className={styles.songTitle}>{e.title}</span>
                        <span className={styles.songArtist}>{e.artist}</span>
                      </span>
                      <span className={styles.count}>
                        {e.plays} {e.plays === 1 ? "vez" : "veces"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>

          <section className={styles.section}>
            <h4>
              <User size={14} /> Tus artistas
            </h4>
            <ul className={styles.artists}>
              {data.topArtists.map(([name, v]) => (
                <li key={name}>
                  <div className={styles.artistRow}>
                    <span>{name}</span>
                    <small>{fmtLong(v.seconds)}</small>
                  </div>
                  <div className={styles.meter}>
                    <div style={{ width: `${(v.seconds / maxArtist) * 100}%` }} />
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      <div className={styles.footer}>
        <small>
          Desde el {new Date(stats.since).toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric" })}
        </small>
        <Button variant="ghost" size="sm" onClick={player.resetStats} disabled={empty}>
          <RotateCcw size={14} /> Reiniciar
        </Button>
      </div>
    </div>
  );
};