import { useState } from "react";
import { Link2, Loader2, Pause, Play, Radio, Search, Square, Star } from "lucide-react";
import { Input } from "./Input";
import { Button } from "./Button";
import { searchStations, type StationQuery } from "../helpers/radioSearch";
import type { Player, Station } from "../helpers/usePlayer";
import styles from "./RadioPanel.module.css";

const QUICK: { label: string; q: StationQuery }[] = [
  { label: "En español", q: { language: "spanish" } },
  { label: "Pop", q: { tag: "pop" } },
  { label: "Rock", q: { tag: "rock" } },
  { label: "Latina", q: { tag: "latin" } },
  { label: "Reggaetón", q: { tag: "reggaeton" } },
  { label: "Jazz", q: { tag: "jazz" } },
  { label: "Clásica", q: { tag: "classical" } },
  { label: "Electrónica", q: { tag: "electronic" } },
  { label: "Lo-fi", q: { tag: "lofi" } },
  { label: "Noticias", q: { tag: "news" } },
];

export const RadioPanel = ({ player }: { player: Player }) => {
  const { station, radioState, savedStations } = player;
  const [query, setQuery] = useState("");
  const [active, setActive] = useState<string | null>(null);
  const [results, setResults] = useState<Station[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [showUrl, setShowUrl] = useState(false);
  const [urlName, setUrlName] = useState("");
  const [url, setUrl] = useState("");

  const run = async (q: StationQuery, label: string) => {
    setActive(label);
    setBusy(true);
    setFailed(false);
    try {
      setResults(await searchStations(q));
    } catch {
      setFailed(true);
      setResults(null);
    } finally {
      setBusy(false);
    }
  };

  const saved = (s: Station) => savedStations.some((x) => x.id === s.id);

  const row = (s: Station) => {
    const isOn = station?.id === s.id;
    return (
      <li key={s.id} className={`${styles.row} ${isOn ? styles.rowOn : ""}`}>
        <button type="button" className={styles.main} onClick={() => (isOn ? player.toggleRadio() : player.playStation(s))}>
          <span className={styles.logo}>
            {s.favicon ? (
              <img src={s.favicon} alt="" loading="lazy" onError={(e) => (e.currentTarget.style.display = "none")} />
            ) : null}
            <Radio size={16} />
          </span>
          <span className={styles.text}>
            <span className={styles.name}>{s.name}</span>
            <span className={styles.sub}>{[s.country, s.tags].filter(Boolean).join(" · ") || "Radio en vivo"}</span>
          </span>
          <span className={styles.playIcon}>
            {isOn && radioState === "loading" ? (
              <Loader2 size={18} className={styles.spin} />
            ) : isOn && radioState === "playing" ? (
              <Pause size={18} fill="currentColor" />
            ) : (
              <Play size={18} fill="currentColor" />
            )}
          </span>
        </button>
        <button
          type="button"
          className={`${styles.save} ${saved(s) ? styles.saved : ""}`}
          aria-label={saved(s) ? "Quitar de mis emisoras" : "Guardar en mis emisoras"}
          onClick={() => player.toggleSaveStation(s)}
        >
          <Star size={16} fill={saved(s) ? "currentColor" : "none"} />
        </button>
      </li>
    );
  };

  return (
    <div className={styles.panel}>
      {station && (
        <div className={styles.now}>
          <span className={styles.nowBadge}>{radioState === "playing" ? "EN VIVO" : radioState === "loading" ? "CONECTANDO…" : "EN PAUSA"}</span>
          <strong>{station.name}</strong>
          <div className={styles.nowBtns}>
            <Button size="sm" onClick={player.toggleRadio}>
              {radioState === "playing" ? <Pause size={14} /> : <Play size={14} />}
              {radioState === "playing" ? "Pausa" : "Reanudar"}
            </Button>
            <Button size="sm" variant="outline" onClick={player.stopRadio}>
              <Square size={14} /> Detener
            </Button>
          </div>
        </div>
      )}

      {savedStations.length > 0 && (
        <section className={styles.section}>
          <h4>Mis emisoras</h4>
          <ul className={styles.list}>{savedStations.map(row)}</ul>
        </section>
      )}

      <section className={styles.section}>
        <h4>Buscar emisoras</h4>
        <form
          className={styles.search}
          onSubmit={(e) => {
            e.preventDefault();
            if (query.trim()) void run({ name: query.trim() }, "search");
          }}
        >
          <Search size={15} />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Nombre de la emisora…" aria-label="Buscar emisora" />
        </form>
        <div className={styles.chips}>
          {QUICK.map((c) => (
            <button
              key={c.label}
              type="button"
              className={`${styles.chip} ${active === c.label ? styles.chipOn : ""}`}
              onClick={() => void run(c.q, c.label)}
            >
              {c.label}
            </button>
          ))}
        </div>
        {busy && (
          <p className={styles.note}>
            <Loader2 size={14} className={styles.spin} /> Buscando emisoras…
          </p>
        )}
        {failed && <p className={styles.note}>No pude conectar con el directorio de radios. Revisa tu conexión.</p>}
        {!busy && results && results.length === 0 && <p className={styles.note}>No encontré emisoras compatibles.</p>}
        {!busy && results && results.length > 0 && <ul className={styles.list}>{results.map(row)}</ul>}
        {!results && !busy && !failed && (
          <p className={styles.note}>Elige un estilo o busca por nombre. Hay miles de radios de todo el mundo.</p>
        )}
      </section>

      <section className={styles.section}>
        <button type="button" className={styles.linkBtn} onClick={() => setShowUrl((v) => !v)}>
          <Link2 size={14} /> Añadir emisora por enlace
        </button>
        {showUrl && (
          <form
            className={styles.urlForm}
            onSubmit={(e) => {
              e.preventDefault();
              const clean = url.trim();
              if (!/^https?:\/\//i.test(clean)) return;
              const st: Station = { id: `url-${clean}`, name: urlName.trim() || "Mi emisora", url: clean };
              player.toggleSaveStation(st);
              player.playStation(st);
              setUrl("");
              setUrlName("");
              setShowUrl(false);
            }}
          >
            <Input value={urlName} onChange={(e) => setUrlName(e.target.value)} placeholder="Nombre" aria-label="Nombre de la emisora" />
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/stream" aria-label="Enlace del stream" />
            <Button type="submit" size="sm" disabled={!/^https?:\/\//i.test(url.trim())}>
              Guardar y escuchar
            </Button>
          </form>
        )}
      </section>

      <p className={styles.fine}>
        Directorio de radio-browser.info. La radio no pasa por el ecualizador ni los visualizadores.
      </p>
    </div>
  );
};