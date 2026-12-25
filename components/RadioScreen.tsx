import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlarmClock,
  Bookmark,
  Check,
  ChevronDown,
  Dices,
  Globe2,
  House,
  Link2,
  Loader2,
  MapPin,
  Pause,
  Play,
  Search,
  Star,
  Timer,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { RadioTower } from "./RadioTower";
import { Button } from "./Button";
import { Input } from "./Input";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import { SLEEP_OPTIONS, sleepLabel } from "../helpers/playOptions";
import { RadioDial } from "./RadioDial";
import { RadioGlobe, type GlobeHandle, type GlobeView } from "./RadioGlobe";
import { onBackButton } from "../app/nativeShell";
import { countryAt, getWorld, nearest, zoomFor } from "../helpers/globe";
import { GENRES, genreById } from "../helpers/radioGenres";
import { addRecent, readRecent } from "../helpers/radioRecent";
import {
  countryName,
  flagOf,
  homeCountry,
  loadCountries,
  loadCountry,
  loadLanguages,
  loadStates,
  loadWorld,
  placeOf,
  searchStations,
  type CountryOption,
  type Option,
  type StationFilters,
} from "../helpers/radioSearch";
import type { Player, Station } from "../helpers/usePlayer";
import styles from "./RadioScreen.module.css";

type Tab = "planet" | "explore" | "saved";
type Picker = "cc" | "state" | "language" | "genre";

const PICKERS: { id: Picker; label: string }[] = [
  { id: "cc", label: "País" },
  { id: "state", label: "Estado" },
  { id: "language", label: "Idioma" },
  { id: "genre", label: "Género" },
];

/** Géneros a mano sobre el planeta. */
const CHIPS = ["regional", "pop", "rock", "reggaeton", "cumbia", "romantica", "electronica", "80s", "jazz", "clasica", "noticias", "deportes"];

const fmt = (n: number) => n.toLocaleString("es-MX");
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const Logo = ({ station, big, onAir }: { station: Station; big?: boolean; onAir?: boolean }) => {
  const [bad, setBad] = useState(false);
  useEffect(() => setBad(false), [station.favicon]);
  return (
    <span className={`${styles.logo} ${big ? styles.logoBig : ""}`} aria-hidden="true">
      <RadioTower size={big ? 24 : 18} onAir={onAir} />
      {station.favicon && !bad && <img src={station.favicon} alt="" loading="lazy" onError={() => setBad(true)} />}
    </span>
  );
};

interface Props {
  player: Player;
  onClose: () => void;
  onOpenAlarm: () => void;
}

/** La sección de radio a pantalla completa: planeta-vinilo con dial, búsqueda y guardadas. */
const RadioScreen = ({ player, onClose, onOpenAlarm }: Props) => {
  const { station, radioState, savedStations, playStation } = player;
  const [tab, setTab] = useState<Tab>("planet");
  const [sleepOpen, setSleepOpen] = useState(false);
  const home = useMemo(homeCountry, []);

  // ---- Emisoras del mapa: las más escuchadas del mundo y los países que se van visitando
  const [byId, setById] = useState<Map<string, Station>>(() => new Map());
  const [busy, setBusy] = useState<string | null>("Buscando señal…");
  const [offline, setOffline] = useState(false);
  const asked = useRef(new Set<string>());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const merge = useCallback((list: Station[]) => {
    setById((prev) => {
      const next = new Map(prev);
      for (const s of list) if (s.lat !== undefined && !next.has(s.id)) next.set(s.id, s);
      return next.size === prev.size ? prev : next;
    });
  }, []);

  const visit = useCallback(
    async (cc: string): Promise<Station[]> => {
      const first = !asked.current.has(cc);
      asked.current.add(cc);
      if (first) setBusy(`Buscando en ${countryName(cc, "ese país")}…`);
      try {
        const list = await loadCountry(cc);
        if (alive.current) {
          merge(list);
          setOffline(false);
        }
        return list;
      } catch {
        asked.current.delete(cc);
        if (alive.current) setOffline(true);
        return [];
      } finally {
        if (first && alive.current) setBusy(null);
      }
    },
    [merge],
  );

  // ---- Lo sintonizado y el dial
  const [tuned, setTuned] = useState<Station | null>(station);
  const [dial, setDial] = useState<{ title: string; list: Station[]; zone: boolean }>({ title: "", list: [], zone: true });
  const [genre, setGenre] = useState<string | null>(null);
  const [recent, setRecent] = useState(readRecent);
  const globe = useRef<GlobeHandle>(null);
  const [view, setView] = useState<GlobeView>(() => {
    const c = getWorld().countries.get(home);
    if (station?.lat !== undefined && station.lon !== undefined) return { lat: station.lat, lon: station.lon, zoom: 3 };
    return { lat: c?.lat ?? 20, lon: (c?.lon ?? -100) - 50, zoom: 1 };
  });
  const [lit, setLit] = useState<string | null>(station?.cc ?? home);

  const all = useMemo(
    () => [...byId.values()].sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0)),
    [byId],
  );
  const shown = useMemo(() => (genre ? all.filter((s) => s.genres?.includes(genre)) : all), [all, genre]);

  /** Las vecinas de una emisora, de oeste a este: girar el dial es recorrer el mapa. */
  const zoneOf = useCallback((st: Station, pool: Station[]) => {
    const near = nearest(pool, st.lat!, st.lon!, 41);
    if (!near.some((s) => s.id === st.id)) near.push(st);
    near.sort(
      (a, b) =>
        Math.round(a.lon! * 4) - Math.round(b.lon! * 4) || parseFloat(a.freq ?? "999") - parseFloat(b.freq ?? "999"),
    );
    return { title: `Cerca de ${st.state || countryName(st.cc, st.country) || "aquí"}`, list: near, zone: true };
  }, []);

  const tune = useCallback(
    (st: Station, next?: { title: string; list: Station[]; zone: boolean }) => {
      setTuned(st);
      if (st.cc) setLit(st.cc);
      if (next) setDial(next);
      playStation(st, (next ?? dial).list);
      setRecent(addRecent(st));
      if (st.lat !== undefined && st.lon !== undefined) {
        const z = globe.current?.view().zoom ?? 1;
        globe.current?.flyTo(st.lat, st.lon, z < 1.8 ? 3 : undefined);
      }
    },
    [dial, playStation],
  );

  /** Desde el planeta: suena y el dial se llena con lo que hay alrededor. */
  const pick = (st: Station) => tune(st, zoneOf(st, shown));

  const fromDial = (st: Station) => {
    const i = dial.list.findIndex((s) => s.id === st.id);
    const edge = dial.zone && st.lat !== undefined && (i < 4 || i > dial.list.length - 5);
    tune(st, edge ? zoneOf(st, shown) : undefined);
  };

  // Primera carga: tu país y lo más escuchado del mundo.
  const boot = useCallback(async () => {
    setOffline(false);
    setBusy("Buscando señal…");
    const c = getWorld().countries.get(home);
    const world = loadWorld().then(
      (l) => alive.current && merge(l),
      () => alive.current && setOffline(true),
    );
    const mine = await visit(home);
    if (!alive.current) return;
    setTuned((prev) => {
      if (prev) return prev;
      const st = mine.find((s) => s.lat !== undefined) ?? null;
      return st;
    });
    if (!station && c) globe.current?.flyTo(c.lat, c.lon, zoomFor(c.size));
    setBusy("Buscando en el mundo…");
    await world;
    if (alive.current) setBusy(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home, merge, visit]);
  useEffect(() => {
    void boot();
    if (station?.cc && station.cc !== home) void visit(station.cc);
    // Solo al abrir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // El dial acompaña a lo que se va cargando mientras nadie lo mueve.
  useEffect(() => {
    if (!tuned || !dial.zone) return;
    if (tuned.lat === undefined) {
      if (!dial.list.length) setDial({ title: "Tu emisora", list: [tuned], zone: true });
      return;
    }
    if (dial.list.length < 20 || (genre && !dial.list.every((s) => s.id === tuned.id || s.genres?.includes(genre)))) {
      const z = zoneOf(tuned, shown);
      if (z.list.length !== dial.list.length || !dial.list.length) setDial(z);
    }
  }, [tuned, shown, dial, genre, zoneOf]);

  // La cambiaron desde la notificación.
  useEffect(() => {
    if (!station || station.id === tuned?.id) return;
    setTuned(station);
    if (station.cc) setLit(station.cc);
    if (station.lat !== undefined && station.lon !== undefined) globe.current?.flyTo(station.lat, station.lon);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [station]);

  const setChip = (id: string | null) => {
    setGenre(id);
    if (!dial.zone || !tuned || tuned.lat === undefined) return;
    const pool = id ? all.filter((s) => s.genres?.includes(id)) : all;
    setDial(zoneOf(tuned, pool));
  };

  const goCountry = async (cc: string) => {
    setLit(cc);
    const c = getWorld().countries.get(cc);
    if (c) globe.current?.flyTo(c.lat, c.lon, zoomFor(c.size));
    await visit(cc);
  };

  const rest = (v: GlobeView) => {
    setView(v);
    if (v.zoom < 2) return;
    const cc = countryAt(v.lat, v.lon);
    if (cc && !asked.current.has(cc)) void visit(cc);
  };

  const spin = () => {
    const pool = shown.filter((s) => s.id !== tuned?.id);
    if (!pool.length) return;
    // Primero un país al azar: si no, casi siempre saldrían los que tienen más emisoras.
    const ccs = [...new Set(pool.map((s) => s.cc))];
    const cc = ccs[Math.floor(Math.random() * ccs.length)];
    const own = pool.filter((s) => s.cc === cc);
    const st = own[Math.floor(Math.random() * Math.min(own.length, 12))];
    tune(st, zoneOf(st, shown));
    globe.current?.flyTo(st.lat!, st.lon!, 3, 2);
  };

  // ---- Explorar
  const [filters, setFilters] = useState<StationFilters>({ cc: home });
  const [text, setText] = useState("");
  const [labels, setLabels] = useState<Partial<Record<Picker, string>>>({ cc: countryName(home) });
  const [results, setResults] = useState<Station[]>([]);
  const [more, setMore] = useState(false);
  const [searching, setSearching] = useState<"no" | "new" | "more">("no");
  const [failed, setFailed] = useState(false);
  const [picker, setPicker] = useState<Picker | null>(null);
  const offset = useRef(0);
  const ctl = useRef<AbortController | null>(null);

  const run = useCallback(async (f: StationFilters, page: number) => {
    ctl.current?.abort();
    const mine = new AbortController();
    ctl.current = mine;
    setSearching(page ? "more" : "new");
    setFailed(false);
    try {
      const r = await searchStations(f, page * 50, mine.signal);
      if (mine.signal.aborted) return;
      offset.current = page;
      setMore(r.more);
      setResults((prev) => {
        if (!page) return r.stations;
        const ids = new Set(prev.map((s) => s.id));
        return [...prev, ...r.stations.filter((s) => !ids.has(s.id))];
      });
    } catch {
      if (mine.signal.aborted) return;
      setFailed(true);
      if (!page) setResults([]);
    } finally {
      if (ctl.current === mine) setSearching("no");
    }
  }, []);
  useEffect(() => () => ctl.current?.abort(), []);

  useEffect(() => {
    const name = text.trim();
    const t = window.setTimeout(() => setFilters((f) => ((f.name ?? "") === name ? f : { ...f, name: name || undefined })), 500);
    return () => window.clearTimeout(t);
  }, [text]);

  const exploring = tab === "explore";
  useEffect(() => {
    if (exploring) void run(filters, 0);
  }, [exploring, filters, run]);

  const choose = (kind: Picker, o: Option | null) => {
    setPicker(null);
    setLabels((l) => ({ ...l, [kind]: o?.label, ...(kind === "cc" ? { state: undefined } : {}) }));
    setFilters((f) => ({ ...f, [kind]: o?.value, ...(kind === "cc" ? { state: undefined } : {}) }));
  };

  // ---- Cerrar: botón Atrás y Escape
  const back = useRef(() => {});
  back.current = () => {
    if (sleepOpen) setSleepOpen(false);
    else if (picker) setPicker(null);
    else if (tab !== "planet") setTab("planet");
    else onClose();
  };
  useEffect(() => {
    const off = onBackButton(() => back.current());
    const key = (e: KeyboardEvent) => {
      // Si hay una hoja encima (la alarma), Escape es para ella.
      if (e.key === "Escape" && !e.defaultPrevented) back.current();
    };
    window.addEventListener("keydown", key);
    return () => {
      off();
      window.removeEventListener("keydown", key);
    };
  }, []);
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    rootRef.current?.focus({ preventScroll: true });
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = overflow;
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  // ---- Añadir por enlace
  const [urlName, setUrlName] = useState("");
  const [url, setUrl] = useState("");
  const urlOk = /^https?:\/\/\S+$/i.test(url.trim());

  const isOn = !!tuned && station?.id === tuned.id;
  const live = isOn && radioState === "playing";
  const loading = isOn && radioState === "loading";
  const isSaved = (s: Station) => savedStations.some((x) => x.id === s.id);
  const playTuned = () => {
    if (!tuned) return;
    if (isOn) player.toggleRadio();
    else tune(tuned);
  };

  const meta = (s: Station) =>
    [s.tags, s.bitrate ? `${s.bitrate} kbps` : ""].filter(Boolean).join(" · ") || "Radio en vivo";

  const row = (s: Station, list: Station[], title: string) => {
    const on = station?.id === s.id;
    return (
      <li key={s.id} className={`${styles.row} ${on ? styles.rowOn : ""}`}>
        <button
          type="button"
          className={styles.rowMain}
          onClick={() => (on ? player.toggleRadio() : tune(s, { title, list, zone: false }))}
        >
          <Logo station={s} onAir={on && live} />
          <span className={styles.rowText}>
            <strong>{s.name}</strong>
            <small>
              {[s.freq, placeOf(s)].filter(Boolean).join(" · ") || meta(s)}
              {s.tags && placeOf(s) ? ` · ${s.tags}` : ""}
            </small>
          </span>
          <span className={styles.rowIcon}>
            {on && radioState === "loading" ? (
              <Loader2 size={18} className={styles.turn} />
            ) : on && radioState === "playing" ? (
              <Pause size={18} fill="currentColor" />
            ) : (
              <Play size={18} fill="currentColor" />
            )}
          </span>
        </button>
        <button
          type="button"
          className={`${styles.star} ${isSaved(s) ? styles.starOn : ""}`}
          aria-label={isSaved(s) ? `Quitar ${s.name} de guardadas` : `Guardar ${s.name}`}
          onClick={() => player.toggleSaveStation(s)}
        >
          <Star size={17} fill={isSaved(s) ? "currentColor" : "none"} />
        </button>
      </li>
    );
  };

  const nowCard = tuned && (
    <div className={styles.now}>
      <Logo station={tuned} big onAir={live} />
      <div className={styles.nowText}>
        <small className={live ? styles.liveTag : styles.idleTag}>
          {live ? "En vivo" : loading ? "Sintonizando…" : isOn ? "En pausa" : "Toca ▶ para escuchar"}
        </small>
        <strong>{tuned.name}</strong>
        <span>{[flagOf(tuned.cc), placeOf(tuned) || meta(tuned)].filter(Boolean).join(" ")}</span>
      </div>
      <button
        type="button"
        className={`${styles.star} ${isSaved(tuned) ? styles.starOn : ""}`}
        aria-label={isSaved(tuned) ? "Quitar de guardadas" : "Guardar emisora"}
        onClick={() => player.toggleSaveStation(tuned)}
      >
        <Star size={20} fill={isSaved(tuned) ? "currentColor" : "none"} />
      </button>
      <button
        type="button"
        className={styles.play}
        aria-label={live || loading ? "Pausar radio" : "Escuchar emisora"}
        onClick={playTuned}
      >
        {loading ? (
          <Loader2 size={22} className={styles.turn} />
        ) : live ? (
          <Pause size={22} fill="currentColor" />
        ) : (
          <Play size={22} fill="currentColor" />
        )}
      </button>
    </div>
  );

  return (
    <div
      ref={rootRef}
      className={styles.root}
      role="dialog"
      aria-modal="true"
      aria-label="Radio"
      tabIndex={-1}
    >
      <header className={styles.head}>
        <Button variant="ghost" size="icon-md" aria-label="Cerrar radio" onClick={onClose}>
          <ChevronDown size={22} />
        </Button>
        <div className={styles.title}>
          <h2>Radio</h2>
          <p role="status">
            {busy && !offline ? (
              <>
                <Loader2 size={11} className={styles.turn} /> {busy}
              </>
            ) : offline && !all.length ? (
              "Sin conexión con el directorio"
            ) : (
              `${fmt((tab === "planet" ? shown : all).length)} emisoras en el planeta`
            )}
          </p>
        </div>
        <Button variant="ghost" size="icon-md" aria-label="Alarma con tu emisora" onClick={onOpenAlarm}>
          <AlarmClock size={19} />
        </Button>
        <Popover open={sleepOpen} onOpenChange={setSleepOpen}>
          <PopoverTrigger asChild>
            <button type="button" className={`${styles.sleep} ${player.sleepActive ? styles.sleepOn : ""}`} aria-label="Temporizador para dormir">
              <Timer size={19} />
              {player.sleepActive && !player.sleepAtTrackEnd && sleepLabel(player.sleepLeft, false)}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className={styles.sleepPop}>
            <strong>Apagar la radio en…</strong>
            {SLEEP_OPTIONS.filter((o) => o.value !== "track").map((o) => (
              <button
                key={o.label}
                type="button"
                onClick={() => {
                  player.setSleep(o.value);
                  setSleepOpen(false);
                }}
              >
                {o.label}
              </button>
            ))}
            {player.sleepActive && (
              <button
                type="button"
                className={styles.sleepOff}
                onClick={() => {
                  player.setSleep(null);
                  setSleepOpen(false);
                }}
              >
                Cancelar temporizador
              </button>
            )}
          </PopoverContent>
        </Popover>
        {tab === "planet" && (
          <Button variant="ghost" size="icon-md" aria-label="Buscar emisoras" onClick={() => setTab("explore")}>
            <Search size={19} />
          </Button>
        )}
      </header>

      {/* El planeta se queda montado para conservar dónde estaba. */}
      <div className={styles.planet} hidden={tab !== "planet"}>
        <div className={styles.chips} role="group" aria-label="Filtrar el planeta por género">
          <button type="button" className={!genre ? styles.chipOn : styles.chip} aria-pressed={!genre} onClick={() => setChip(null)}>
            Todo
          </button>
          {CHIPS.map((id) => (
            <button
              key={id}
              type="button"
              className={genre === id ? styles.chipOn : styles.chip}
              aria-pressed={genre === id}
              onClick={() => setChip(genre === id ? null : id)}
            >
              {genreById(id)?.label}
            </button>
          ))}
        </div>

        <div className={styles.stageWrap}>
          <div className={`${styles.stage} ${live ? styles.spinning : ""}`}>
            <div className={styles.disc} aria-hidden="true" />
            <svg className={styles.ringText} viewBox="0 0 400 400" aria-hidden="true">
              <defs>
                <path id="jj-surco" d="M200 200 m-174 0 a174 174 0 1 1 348 0 a174 174 0 1 1 -348 0" />
              </defs>
              <text>
                <textPath href="#jj-surco" textLength="1080" lengthAdjust="spacing">
                  JJMUSIK RADIO · 33⅓ RPM · EN VIVO DESDE TODO EL MUNDO · LADO A · ESTÉREO ·
                </textPath>
              </text>
            </svg>
            <RadioGlobe
              ref={globe}
              stations={shown}
              selected={tuned}
              playing={live}
              loading={loading}
              highlight={lit}
              start={view}
              onPick={pick}
              onCountry={(cc) => void goCountry(cc)}
              onRest={rest}
            />
            <svg className={styles.arm} viewBox="0 0 90 90" aria-hidden="true">
              <g className={styles.armMove}>
                <path d="M70 18 L30 47" />
                <rect x="17" y="43" width="17" height="9" rx="2.5" transform="rotate(-36 25 48)" />
              </g>
              <circle cx="70" cy="18" r="10" />
              <circle cx="70" cy="18" r="4" className={styles.armPin} />
            </svg>
            <button type="button" className={`${styles.corner} ${styles.tl}`} aria-label="Ir a mi país" onClick={() => void goCountry(home)}>
              <House size={18} />
            </button>
            <button type="button" className={`${styles.corner} ${styles.bl}`} aria-label="Girar el mundo: emisora al azar" onClick={spin}>
              <Dices size={19} />
            </button>
            <button
              type="button"
              className={`${styles.corner} ${styles.br}`}
              aria-label={view.zoom > 5 ? "Ver todo el planeta" : "Acercar"}
              onClick={() => globe.current?.zoomTo(view.zoom > 5 ? 1 : view.zoom * 2.2)}
            >
              {view.zoom > 5 ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
            </button>
          </div>
        </div>

        <div className={styles.deck}>
          {offline && !all.length ? (
            <div className={styles.empty}>
              <p>No pude conectar con el directorio de radios. Revisa tu conexión.</p>
              <Button size="sm" onClick={() => void boot()}>Reintentar</Button>
            </div>
          ) : (
            <>
              {nowCard ?? <p className={styles.hint}>Toca una luz del planeta para escuchar esa emisora.</p>}
              {dial.list.length > 0 && (
                <div className={styles.dialBox}>
                  <p className={styles.dialHead}>
                    <span>{dial.title}</span>
                    <span>{dial.list.length === 1 ? "1 emisora" : `${dial.list.length} emisoras`}</span>
                  </p>
                  <RadioDial stations={dial.list} current={tuned} live={live} onTune={fromDial} />
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {tab === "explore" && (
        <div className={styles.page}>
          <form
            className={styles.searchBox}
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              (document.activeElement as HTMLElement | null)?.blur();
              setFilters((f) => ({ ...f, name: text.trim() || undefined }));
            }}
          >
            <Search size={17} />
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Nombre o frecuencia (92.5)…" aria-label="Buscar emisora por nombre" enterKeyHint="search" />
            {text && (
              <button type="button" aria-label="Borrar búsqueda" onClick={() => setText("")}>
                <X size={16} />
              </button>
            )}
          </form>
          <div className={styles.filters}>
            {PICKERS.map((p) => {
              const value = labels[p.id];
              const off = p.id === "state" && !filters.cc;
              return (
                <div key={p.id} className={`${styles.filter} ${value ? styles.filterOn : ""}`}>
                  <button type="button" disabled={off} onClick={() => setPicker(p.id)}>
                    <small>{p.label}</small>
                    <span>{value ?? (off ? "Elige país" : "Todos")}</span>
                  </button>
                  {value && (
                    <button type="button" className={styles.filterX} aria-label={`Quitar filtro ${p.label}`} onClick={() => choose(p.id, null)}>
                      <X size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {filters.cc && (
            <button
              type="button"
              className={styles.mapLink}
              onClick={() => {
                setTab("planet");
                void goCountry(filters.cc!);
              }}
            >
              <Globe2 size={15} /> Ver {labels.cc} en el planeta
            </button>
          )}
          {searching === "new" ? (
            <p className={styles.hint}>
              <Loader2 size={15} className={styles.turn} /> Buscando emisoras…
            </p>
          ) : failed ? (
            <div className={styles.empty}>
              <p>No pude conectar con el directorio de radios.</p>
              <Button size="sm" onClick={() => void run(filters, 0)}>Reintentar</Button>
            </div>
          ) : results.length === 0 ? (
            <p className={styles.hint}>No encontré emisoras así. Prueba quitando algún filtro.</p>
          ) : (
            <>
              <ul className={styles.list}>{results.map((s) => row(s, results, "Tu búsqueda"))}</ul>
              {more && (
                <Button variant="outline" disabled={searching === "more"} onClick={() => void run(filters, offset.current + 1)}>
                  {searching === "more" ? "Cargando…" : "Cargar más"}
                </Button>
              )}
            </>
          )}
        </div>
      )}

      {tab === "saved" && (
        <div className={styles.page}>
          <section>
            <h3>Mis emisoras</h3>
            {savedStations.length ? (
              <ul className={styles.list}>{savedStations.map((s) => row(s, savedStations, "Mis emisoras"))}</ul>
            ) : (
              <p className={styles.hint}>Toca la estrella de una emisora para tenerla siempre aquí.</p>
            )}
          </section>
          {recent.length > 0 && (
            <section>
              <h3>Escuchadas hace poco</h3>
              <ul className={styles.list}>{recent.map((s) => row(s, recent, "Escuchadas hace poco"))}</ul>
            </section>
          )}
          <section>
            <h3>Añadir por enlace</h3>
            <form
              className={styles.urlForm}
              onSubmit={(e) => {
                e.preventDefault();
                if (!urlOk) return;
                const link = url.trim();
                const st: Station = { id: `url-${link}`, name: urlName.trim() || "Mi emisora", url: link };
                if (!isSaved(st)) player.toggleSaveStation(st);
                tune(st, { title: "Mis emisoras", list: [...savedStations.filter((s) => s.id !== st.id), st], zone: false });
                setUrl("");
                setUrlName("");
              }}
            >
              <Input value={urlName} onChange={(e) => setUrlName(e.target.value)} placeholder="Nombre" aria-label="Nombre de la emisora" />
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/stream" aria-label="Enlace del stream" inputMode="url" />
              <Button type="submit" disabled={!urlOk}>
                <Link2 size={15} /> Guardar y escuchar
              </Button>
            </form>
          </section>
          <p className={styles.fine}>
            Emisoras del directorio libre radio-browser.info. Mapa: Natural Earth. La radio usa internet y no pasa por el
            ecualizador ni los visualizadores.
          </p>
        </div>
      )}

      {tab !== "planet" && tuned && isOn && <div className={styles.miniNow}>{nowCard}</div>}

      <nav className={styles.tabs} aria-label="Secciones de la radio">
        {(
          [
            ["planet", "Planeta", <Globe2 key="p" size={19} />],
            ["explore", "Explorar", <Search key="e" size={19} />],
            ["saved", "Guardadas", <Bookmark key="s" size={19} />],
          ] as const
        ).map(([id, label, icon]) => (
          <button key={id} type="button" aria-current={tab === id ? "page" : undefined} className={tab === id ? styles.tabOn : ""} onClick={() => setTab(id)}>
            {icon}
            {label}
          </button>
        ))}
      </nav>

      {picker && (
        <OptionPicker
          kind={picker}
          country={filters.cc}
          value={filters[picker]}
          onChoose={(o) => choose(picker, o)}
          onClose={() => setPicker(null)}
        />
      )}
    </div>
  );
};

interface PickerProps {
  kind: Picker;
  country?: string;
  value?: string;
  onChoose: (o: Option | null) => void;
  onClose: () => void;
}

/** Lista para elegir país, estado, idioma o género. */
const OptionPicker = ({ kind, country, value, onChoose, onClose }: PickerProps) => {
  const [options, setOptions] = useState<Option[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState("");
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let on = true;
    setFailed(false);
    const load = async (): Promise<Option[]> => {
      if (kind === "genre") return GENRES.map((g) => ({ value: g.id, label: g.label, count: 0 }));
      if (kind === "language") return loadLanguages();
      const all = await loadCountries();
      if (kind === "cc") return all;
      const c = (all as CountryOption[]).find((x) => x.value === country);
      return c ? loadStates(c) : [];
    };
    load().then(
      (o) => on && setOptions(o),
      () => on && setFailed(true),
    );
    return () => {
      on = false;
    };
  }, [kind, country, tries]);

  const titles: Record<Picker, string> = { cc: "País", state: "Estado o región", language: "Idioma", genre: "Género" };
  const needle = plain(q.trim());
  const list = options?.filter((o) => !needle || plain(o.label).includes(needle));

  return (
    <div className={styles.sheetBack} onClick={onClose}>
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label={titles[kind]} onClick={(e) => e.stopPropagation()}>
        <div className={styles.sheetHead}>
          <h3>{titles[kind]}</h3>
          <Button variant="ghost" size="icon-sm" aria-label="Cerrar" onClick={onClose}>
            <X size={18} />
          </Button>
        </div>
        {kind !== "genre" && (
          <div className={styles.searchBox}>
            <Search size={16} />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filtrar…" aria-label={`Filtrar ${titles[kind].toLowerCase()}`} />
          </div>
        )}
        {failed ? (
          <div className={styles.empty}>
            <p>No pude cargar la lista.</p>
            <Button size="sm" onClick={() => setTries((n) => n + 1)}>Reintentar</Button>
          </div>
        ) : !list ? (
          <p className={styles.hint}>
            <Loader2 size={15} className={styles.turn} /> Cargando…
          </p>
        ) : (
          <ul className={kind === "genre" ? styles.optGrid : styles.optList}>
            {!needle && (
              <li>
                <button type="button" className={!value ? styles.optOn : styles.opt} onClick={() => onChoose(null)}>
                  <span>Todos</span>
                  {!value && <Check size={16} />}
                </button>
              </li>
            )}
            {list.map((o) => (
              <li key={o.value}>
                <button type="button" className={o.value === value ? styles.optOn : styles.opt} onClick={() => onChoose(o)}>
                  {kind === "cc" && <span className={styles.flag}>{flagOf(o.value)}</span>}
                  {kind === "state" && <MapPin size={14} />}
                  <span>{o.label}</span>
                  {o.count > 0 && <small>{fmt(o.count)}</small>}
                </button>
              </li>
            ))}
            {list.length === 0 && <li className={styles.hint}>Nada con ese nombre.</li>}
          </ul>
        )}
      </div>
    </div>
  );
};

export default RadioScreen;
