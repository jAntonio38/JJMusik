import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isSortMode, sortTracks, type SortMode } from "./sortTracks";
import { readTrackMeta, META_VERSION, type TrackMeta } from "./readTrackMeta";
import { trackStore } from "./trackStore";
import { albumKey, carryHdCover, hdCoverUrl, loadHdCovers, removeHdCover, saveHdCover } from "./coverHd";
import { putEdits, tagsOf, sameTags, withEdit, type Tags } from "./tagEdits";
import { place, readPending, restoreHistory, savePending, toPending, matchSongs, type Backup, type Placed } from "./backup";
import { mergeRecent } from "./radioRecent";
import { toast } from "./toast";
import { canNativeDecode, decodeErrorText, forgetDecoded, nativePlayableUrl, needsNativeDecode, rememberNative } from "../app/nativeDecode";
import { fetchLyrics } from "./fetchLyrics";
import { lyricsFromText, type Lyrics } from "./parseLrc";
import { translateLines, TranslateError } from "./translateLyrics";
import { droppedPaths } from "./collectDroppedFiles";
import { bassTaps, fxDelays } from "./vizSync";
import { PitchFx, readFx, saveFx, SpaceFx, type FxSettings } from "./soundFx";
import { knowDepth, pureDeck, rememberPure, restDeck, startsPure } from "../app/pureDeck";
import { measureTrack } from "../app/soundIa";
import { needsNativeDecode as heavyDecode } from "../app/nativeDecode";
import { profileOf, readEnhance, recipeFor, saveEnhance, type EnhanceSettings, type Recipe } from "./enhance";
import { EnhanceChain } from "./enhanceChain";
import { mediaTrims, setTrims, stepOf, toFile, toView, trimOf, useTrims, viewLength, type Trim } from "./trims";
import { crumb } from "../app/diagnostics";
import { addListenPlay, addListenSeconds, clearHistory, renameInHistory, saveHistory } from "./listenHistory";

export interface Track {
  id: string;
  file: File;
  meta: TrackMeta;
  coverUrl?: string;
  /**
   * Canciones de una carpeta del teléfono: dirección para reproducirla sin copiarla
   * (entonces `file` es un archivo vacío que solo guarda el nombre).
   */
  src?: string;
  /** Etiquetas del archivo, si el usuario las cambió en JJMusik (`meta` lleva las nuevas). */
  original?: Tags;
}

/** Lo que llega de fuera ya leído (p. ej. una carpeta del teléfono). */
export interface ExternalTrack {
  id: string;
  file: File;
  meta: TrackMeta;
  src: string;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
}

export type RepeatMode = "off" | "all" | "one";
export type SleepOption = number | "track" | null;

const EQ_BANDS = [60, 230, 910, 3600, 14000];

export interface Tone {
  bass: number;
  mid: number;
  treble: number;
}

// How much each tone knob moves each EQ band (60 Hz, 230 Hz, 910 Hz, 3.6 kHz, 14 kHz).
const TONE_WEIGHTS = {
  bass: [1, 0.5, 0, 0, 0],
  mid: [0, 0.35, 1, 0.35, 0],
  treble: [0, 0, 0, 0.5, 1],
};

const bandGain = (eq: number[], tone: Tone, i: number) =>
  Math.max(
    -20,
    Math.min(
      20,
      (eq[i] ?? 0) +
        tone.bass * TONE_WEIGHTS.bass[i] +
        tone.mid * TONE_WEIGHTS.mid[i] +
        tone.treble * TONE_WEIGHTS.treble[i],
    ),
  );
const SETTINGS_KEY = "reproductor-settings";
/** Última canción, punto y lista, para seguir donde se quedó al abrir la app. */
const LAST_KEY = "jjmusik-ultima-cancion";
const PLAYLISTS_KEY = "reproductor-playlists";
const FAVS_KEY = "reproductor-favs";
const STATS_KEY = "reproductor-stats";
const RATINGS_KEY = "reproductor-ratings";
const STATIONS_KEY = "reproductor-stations";
const FADE_SECONDS = 8;

/** An internet radio station. */
export interface Station {
  id: string;
  name: string;
  url: string;
  favicon?: string;
  tags?: string;
  country?: string;
  /** Código de país ("MX"). */
  cc?: string;
  state?: string;
  /** Lugar en el mapa. */
  lat?: number;
  lon?: number;
  /** "92.5 FM", si el nombre la trae. */
  freq?: string;
  /** Ids de helpers/radioGenres. */
  genres?: string[];
  codec?: string;
  bitrate?: number;
  clicks?: number;
}

export type RadioState = "off" | "loading" | "playing" | "paused";

function loadJson<T>(key: string, fallback: T, check: (v: unknown) => boolean): T {
  try {
    const raw = JSON.parse(localStorage.getItem(key) ?? "null");
    return check(raw) ? (raw as T) : fallback;
  } catch {
    return fallback;
  }
}

const folderOf = (f: File): string | undefined => {
  const p = f.webkitRelativePath || droppedPaths.get(f) || "";
  const i = p.lastIndexOf("/");
  return i > 0 ? p.slice(0, i) : undefined;
};
/** Choices for the crossfade between songs (seconds; 0 = off). */
export const CROSSFADE_OPTIONS = [0, 3, 6, 9, 12];

export interface TrackStat {
  plays: number;
  seconds: number;
  last: number;
  title: string;
  artist: string;
  album: string;
}

export interface ListenStats {
  since: number;
  tracks: Record<string, TrackStat>;
  /** Seconds listened per local day (YYYY-MM-DD). */
  days: Record<string, number>;
}

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const freshStats = (): ListenStats => ({ since: Date.now(), tracks: {}, days: {} });

function loadStats(): ListenStats {
  try {
    const raw = JSON.parse(localStorage.getItem(STATS_KEY) ?? "null");
    if (raw && typeof raw === "object" && raw.tracks && raw.days) return raw as ListenStats;
  } catch {
    // Falls through to empty stats.
  }
  return freshStats();
}

function loadFavs(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(FAVS_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

interface TailDeck {
  el: HTMLAudioElement;
  gain: GainNode;
  url: string | null;
  timer: number;
}
const AUDIO_EXT =
  /\.(flac|mp3|wav|wave|ogg|oga|opus|m4a|m4b|aac|aif|aiff|aifc|alac|webm|weba|mka|wma|ape|wv|mp4|caf|3gp|amr|ac3|eac3|ec3|thd)$/i;

export const isAudioFile = (f: File) =>
  f.type.startsWith("audio/") || AUDIO_EXT.test(f.name);
const isLrcFile = (f: File) => /\.lrc$/i.test(f.name);
const baseName = (name: string) =>
  name.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "").toLowerCase();

interface Settings {
  volume: number;
  shuffle: boolean;
  repeat: RepeatMode;
  rate: number;
  eq: number[];
  tone: Tone;
  crossfade: number;
}

function loadSettings(): Partial<Settings> {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function loadPlaylists(): Playlist[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PLAYLISTS_KEY) ?? "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/** `raw` son las etiquetas del archivo; aquí se les ponen encima las que cambió el usuario. */
const makeTrack = (file: File, raw: TrackMeta, given?: string, src?: string): Track => {
  const id = given ?? `${file.name}-${file.size}-${file.lastModified}`;
  const { meta, original } = withEdit(id, raw);
  return {
    id,
    file,
    meta,
    coverUrl: hdCoverUrl(meta) ?? (meta.cover ? URL.createObjectURL(meta.cover) : undefined),
    ...(src ? { src } : {}),
    ...(original ? { original } : {}),
  };
};

/** Lo que se guarda en la biblioteca: siempre con las etiquetas del archivo, no las editadas. */
const rawMeta = (t: Track, meta = t.meta): TrackMeta => (t.original ? { ...meta, ...t.original } : meta);

/** Dirección para reproducir una canción: la de su carpeta o una temporal del archivo. */
const playUrl = (track: Track) => {
  const url = track.src ?? URL.createObjectURL(track.file);
  knowDepth(url, track.meta.bitDepth);
  return url;
};

/** Baraja (Fisher-Yates); `first`, si se da, queda al principio. */
function makeShuffleOrder(ids: string[], first?: string | null): string[] {
  const rest = ids.filter((id) => id !== first);
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return first && ids.includes(first) ? [first, ...rest] : rest;
}

export function usePlayer() {
  // Dos motores: el de siempre (con ecualizador y efectos) y el directo al DAC. Solo uno manda a la vez.
  const [webAudio] = useState(() => new Audio());
  const [pure, setPureState] = useState(startsPure);
  const audio = pure ? pureDeck() : webAudio;
  const audioRef = useRef(audio);
  const pureRef = useRef(pure);
  const [pureSwitching, setPureSwitching] = useState(false);
  const initial = useRef(loadSettings()).current;

  const [tracks, setTracks] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>(loadPlaylists);
  const [favorites, setFavorites] = useState<string[]>(loadFavs);
  const [ratings, setRatings] = useState<Record<string, number>>(() =>
    loadJson(RATINGS_KEY, {}, (v) => !!v && typeof v === "object" && !Array.isArray(v)),
  );
  /** A temporary list played from the library menu (an album, a genre, a folder…). */
  const [context, setContext] = useState<{ name: string; trackIds: string[] } | null>(null);
  const [savedStations, setSavedStations] = useState<Station[]>(() =>
    loadJson(STATIONS_KEY, [], Array.isArray),
  );
  const [radio] = useState(() => new Audio());
  const [station, setStation] = useState<Station | null>(null);
  const [radioState, setRadioState] = useState<RadioState>("off");
  /** Emisoras vecinas en el dial: "siguiente" y "anterior" de la notificación pasan por ellas. */
  const radioListRef = useRef<Station[]>([]);
  const stationRef = useRef<Station | null>(null);
  stationRef.current = station;
  const radioPausedAtRef = useRef(0);
  const [crossfade, setCrossfade] = useState<number>(
    CROSSFADE_OPTIONS.includes(initial.crossfade ?? -1) ? (initial.crossfade as number) : 0,
  );
  const [statsTick, setStatsTick] = useState(0);
  const [activeList, setActiveListState] = useState<string>("all");
  /** Canciones elegidas con "Reproducir siguiente" / "Añadir a la cola": suenan antes que la lista. */
  const [upNext, setUpNext] = useState<string[]>([]);
  const upNextRef = useRef<string[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(initial.volume ?? 0.8);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffleState] = useState(initial.shuffle ?? false);
  const [repeat, setRepeat] = useState<RepeatMode>(initial.repeat ?? "off");
  const [rate, setRateState] = useState(initial.rate ?? 1);
  const [eq, setEq] = useState<number[]>(
    initial.eq?.length === EQ_BANDS.length ? initial.eq : EQ_BANDS.map(() => 0),
  );
  const [tone, setToneState] = useState<Tone>(() => ({
    bass: initial.tone?.bass ?? 0,
    mid: initial.tone?.mid ?? 0,
    treble: initial.tone?.treble ?? 0,
  }));
  const [loading, setLoading] = useState(0);
  const [ready, setReady] = useState(false);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [lyricsSearching, setLyricsSearching] = useState(false);
  const [sleepEnd, setSleepEnd] = useState<number | null>(null);
  const [sleepAtTrackEnd, setSleepAtTrackEnd] = useState(false);
  const [sleepLeft, setSleepLeft] = useState(0);
  const [audioCtx, setAudioCtx] = useState<AudioContext | null>(null);
  const [translating, setTranslating] = useState<{ done: number; total: number } | null>(null);

  // Cómo se ordena la lista activa (y en qué orden suena). Se recuerda.
  const [sortMode, setSortModeState] = useState<SortMode>(() => {
    const v = localStorage.getItem("jjmusik-orden");
    return isSortMode(v) ? v : "manual";
  });
  const setSortMode = useCallback((m: SortMode) => {
    setSortModeState(m);
    localStorage.setItem("jjmusik-orden", m);
  }, []);
  const playsOfRef = useRef<(id: string) => number>(() => 0);

  // Active list: the whole library, the favorites, a menu list or one playlist.
  const queue: Track[] = useMemo(() => {
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const pick = (ids: string[]) => ids.map((id) => byId.get(id)).filter((t): t is Track => !!t);
    const base =
      activeList === "all"
        ? tracks
        : activeList === "fav"
          ? pick(favorites)
          : activeList === "ctx"
            ? pick(context?.trackIds ?? [])
            : pick(playlists.find((p) => p.id === activeList)?.trackIds ?? []);
    // Las listas del menú (álbum, más escuchadas…) conservan su propio orden.
    return activeList === "ctx" ? base : sortTracks(base, sortMode, playsOfRef.current);
  }, [activeList, tracks, favorites, context, playlists, sortMode]);
  // Aleatorio: un orden fijo, sorteado al activarlo, para que la lista pueda mostrar
  // de verdad qué sonará después (antes se elegía al azar en cada salto).
  const [shuffleOrder, setShuffleOrder] = useState<string[]>([]);
  const queueKey = useMemo(() => queue.map((t) => t.id).join("\u0001"), [queue]);
  /** El orden real en que van a sonar las canciones de la lista activa. */
  const playOrder: Track[] = useMemo(() => {
    if (!shuffle || shuffleOrder.length === 0) return queue;
    const byId = new Map(queue.map((t) => [t.id, t]));
    const out = shuffleOrder.map((id) => byId.get(id)).filter((t): t is Track => !!t);
    // Lo que aún no está en el sorteo (acaba de llegar) va al final.
    if (out.length < queue.length) {
      const inOrder = new Set(shuffleOrder);
      for (const t of queue) if (!inOrder.has(t.id)) out.push(t);
    }
    return out;
  }, [shuffle, shuffleOrder, queue]);
  useEffect(() => {
    if (!shuffle) {
      setShuffleOrder((prev) => (prev.length ? [] : prev));
      return;
    }
    setShuffleOrder((prev) => {
      const ids = queueKey ? queueKey.split("\u0001") : [];
      const set = new Set(ids);
      const kept = prev.filter((id) => set.has(id));
      if (kept.length === ids.length && kept.length === prev.length) return prev;
      // La misma lista con canciones nuevas o quitadas: se respeta el sorteo que ya había.
      if (prev.length && kept.length >= ids.length / 2) {
        const keptSet = new Set(kept);
        return [...kept, ...makeShuffleOrder(ids.filter((id) => !keptSet.has(id)))];
      }
      return makeShuffleOrder(ids, currentIdRef.current);
    });
  }, [shuffle, queueKey]);
  const activeListName =
    activeList === "all"
      ? "Biblioteca"
      : activeList === "fav"
        ? "Favoritas"
        : activeList === "ctx"
          ? (context?.name ?? "Selección")
          : (playlists.find((p) => p.id === activeList)?.name ?? "Lista");

  // Latest values for event handlers (they must not close over stale state).
  const tracksRef = useRef<Track[]>([]);
  tracksRef.current = tracks;
  const queueRef = useRef<Track[]>([]);
  queueRef.current = queue;
  const playOrderRef = useRef<Track[]>([]);
  playOrderRef.current = playOrder;
  const playlistsRef = useRef<Playlist[]>([]);
  playlistsRef.current = playlists;
  const activeListRef = useRef("all");
  activeListRef.current = activeList;
  const currentIdRef = useRef<string | null>(null);
  currentIdRef.current = currentId;
  const shuffleRef = useRef(shuffle);
  shuffleRef.current = shuffle;
  /** Activar el aleatorio sortea un orden nuevo que empieza por la canción que suena. */
  const setShuffle = useCallback((on: boolean) => {
    shuffleRef.current = on;
    setShuffleState(on);
    const ids = queueRef.current.map((t) => t.id);
    const order = on ? makeShuffleOrder(ids, currentIdRef.current) : [];
    setShuffleOrder(order);
    if (on) {
      const byId = new Map(queueRef.current.map((t) => [t.id, t]));
      playOrderRef.current = order.map((id) => byId.get(id)).filter((t): t is Track => !!t);
    } else {
      playOrderRef.current = queueRef.current;
    }
  }, []);
  const repeatRef = useRef(repeat);
  repeatRef.current = repeat;
  const eqRef = useRef(eq);
  eqRef.current = eq;
  const toneRef = useRef(tone);
  toneRef.current = tone;
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const sleepTrackRef = useRef(false);
  sleepTrackRef.current = sleepAtTrackEnd;
  const crossfadeRef = useRef(crossfade);
  crossfadeRef.current = crossfade;

  const objectUrlRef = useRef<string | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const preGainRef = useRef<GainNode | null>(null);
  const mainGainRef = useRef<GainNode | null>(null);
  const tailRef = useRef<TailDeck | null>(null);
  const fadingRef = useRef(false);
  const loadSeqRef = useRef(0);
  const statsRef = useRef<ListenStats>(loadStats());
  playsOfRef.current = (id) => statsRef.current.tracks[id]?.plays ?? 0;
  const listenRef = useRef({ id: "", lastPos: 0, listened: 0, counted: false, unsaved: 0 });
  const errorStreak = useRef(0);
  /** Canciones que ya se intentó decodificar con el teléfono (para no repetirlo en bucle). */
  const nativeTriedRef = useRef(new Set<string>());
  /** Reintentos por canción cuando la lectura se corta a mitad. */
  const midRetryRef = useRef(new Map<string, number>());
  /** Canción recuperada al abrir, en pausa: si da error, no debe empezar a sonar sola. */
  const cuedRef = useRef<string | null>(null);
  /** Punto donde se quedó la canción guardada al abrir la app. */
  const cueAtRef = useRef(0);
  /** Pasa a la siguiente canción tras un error (se rellena más abajo, cuando existe pickNext). */
  const skipAfterErrorRef = useRef<(id: string) => void>(() => undefined);
  const orderRef = useRef(0);
  /** Cuándo se pidió reproducir (para medir cuánto tarda en sonar). */
  const playReqRef = useRef<{ t: number; via: string } | null>(null);
  /** Cuándo se pausó (tras una pausa larga en segundo plano hay que "despertar" el audio). */
  const pausedAtRef = useRef(0);
  /** Último segundo que se pasó a la pantalla con la app oculta. */
  const hiddenAtRef = useRef(0);

  const chainRef = useRef<EnhanceChain | null>(null);
  const fxRef = useRef<{ pitch: PitchFx; space: SpaceFx } | null>(null);

  // ---- Web Audio graph: element -> fade gain -> 5-band EQ -> analyser -> speakers
  // A second "tail" element joins the EQ input to carry the end of a song during a crossfade.
  const ensureGraph = useCallback(() => {
    // En modo bit-perfect nada debe tocar el sonido: ni ecualizador ni analizador.
    if (pureRef.current) return;
    if (ctxRef.current) {
      if (ctxRef.current.state === "suspended") void ctxRef.current.resume();
      return;
    }
    const Ctx =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return;
    try {
      // "playback": búferes más grandes. En música no importa la latencia y así el
      // sonido es más estable (sin cortes) y gasta menos batería con la pantalla apagada.
      const ctx = new Ctx({ latencyHint: "playback" });
      const source = ctx.createMediaElementSource(webAudio);
      const mainGain = ctx.createGain();
      const pre = ctx.createGain();
      source.connect(mainGain);
      const filters = EQ_BANDS.map((freq, i) => {
        const f = ctx.createBiquadFilter();
        f.type =
          i === 0
            ? "lowshelf"
            : i === EQ_BANDS.length - 1
              ? "highshelf"
              : "peaking";
        f.frequency.value = freq;
        f.Q.value = 1;
        f.gain.value = bandGain(eqRef.current, toneRef.current, i);
        return f;
      });
      const node = ctx.createAnalyser();
      node.fftSize = 2048;
      // Poco suavizado aquí: el visualizador hace su propia subida rápida / bajada suave.
      node.smoothingTimeConstant = 0.45;
      // Más margen arriba: con la música masterizada muy fuerte los graves ya no se
      // quedan pegados al máximo y se ve cada golpe.
      node.minDecibels = -90;
      node.maxDecibels = -12;
      // «Mejora inteligente»: entre la entrada y el ecualizador. Apagada, el sonido pasa tal cual.
      // Antes, el cambio de tono; y al final, el sonido envolvente.
      const tuned = ctx.createGain();
      const pitchFx = new PitchFx(ctx, pre, tuned);
      const chain = new EnhanceChain(ctx, tuned, filters[0]);
      mainGain.connect(chain.level);
      chain.level.connect(pre);
      chain.tailLevel.connect(pre);
      let last: AudioNode = filters[0];
      filters.slice(1).forEach((f) => {
        last.connect(f);
        last = f;
      });
      const spaced = ctx.createGain();
      const spaceFx = new SpaceFx(ctx, last, spaced);
      last = spaced;
      last.connect(node);
      node.connect(ctx.destination);
      fxDelays.set(node, () => pitchFx.delay);
      fxRef.current = { pitch: pitchFx, space: spaceFx };
      // Oído solo para el bombo y el bajo: filtro de 150 Hz y un analizador sin suavizado.
      try {
        const low = ctx.createBiquadFilter();
        low.type = "lowpass";
        low.frequency.value = 150;
        low.Q.value = 0.7;
        const bassNode = ctx.createAnalyser();
        bassNode.fftSize = 1024;
        bassNode.smoothingTimeConstant = 0;
        last.connect(low);
        low.connect(bassNode);
        bassTaps.set(node, bassNode);
      } catch {
        // Sin él, los golpes se buscan en el espectro normal.
      }
      try {
        const tailEl = new Audio();
        const tailSource = ctx.createMediaElementSource(tailEl);
        const tailGain = ctx.createGain();
        tailGain.gain.value = 0;
        tailSource.connect(tailGain);
        tailGain.connect(chain.tailLevel);
        tailRef.current = { el: tailEl, gain: tailGain, url: null, timer: 0 };
      } catch {
        // No crossfade on this browser; songs just change normally.
      }
      ctxRef.current = ctx;
      chainRef.current = chain;
      filtersRef.current = filters;
      preGainRef.current = pre;
      mainGainRef.current = mainGain;
      setAnalyser(node);
      setAudioCtx(ctx);
    } catch {
      // Audio keeps working through the plain element if the graph can't be built.
    }
  }, [webAudio]);

  useEffect(() => {
    // Lower the level a little when boosting so the output doesn't clip.
    let maxBoost = 0;
    filtersRef.current.forEach((f, i) => {
      const g = bandGain(eq, tone, i);
      f.gain.value = g;
      maxBoost = Math.max(maxBoost, g);
    });
    if (preGainRef.current) {
      preGainRef.current.gain.value = Math.pow(10, (-maxBoost * 0.8) / 20);
    }
  }, [eq, tone, analyser]);

  // ---- Core playback
  const playTrack = useCallback(
    async (id: string, fadeIn = 0) => {
      const track = tracksRef.current.find((t) => t.id === id);
      if (!track) return;
      ensureGraph();
      loadSeqRef.current += 1;
      fadingRef.current = false;
      const ctx = ctxRef.current;
      const g = mainGainRef.current;
      if (ctx && g) {
        const t = ctx.currentTime;
        g.gain.cancelScheduledValues(t);
        if (fadeIn > 0) {
          g.gain.setValueAtTime(0, t);
          g.gain.linearRampToValueAtTime(1, t + fadeIn);
        } else {
          g.gain.setValueAtTime(1, t);
        }
      }
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
      cuedRef.current = null;
      midRetryRef.current.delete(id);
      currentIdRef.current = id;
      setCurrentId(id);
      setCurrentTime(trimOf(id)?.from ?? 0);
      setDuration(track.meta.duration);
      let url: string;
      if (needsNativeDecode(track)) {
        // Dolby y compañía: el teléfono lo decodifica primero (la 2.ª vez sale de la caché).
        const seq = loadSeqRef.current;
        audio.pause();
        try {
          url = await nativePlayableUrl(track);
        } catch (e) {
          if (seq !== loadSeqRef.current) return;
          toast.error(`No se puede reproducir: ${track.meta.title}`, { description: decodeErrorText(e, track) });
          skipAfterErrorRef.current(track.id);
          return;
        }
        if (seq !== loadSeqRef.current) return; // ya se eligió otra canción
      } else {
        url = playUrl(track);
      }
      objectUrlRef.current = url;
      audio.src = url;
      audio.defaultPlaybackRate = rateRef.current;
      audio.playbackRate = rateRef.current;
      // Con recorte, arranca directo donde empieza la canción (antes de cargar, vale como punto de inicio).
      const trim = trimOf(id);
      if (trim && trim.from > 0) audio.currentTime = trim.from;
      try {
        await audio.play();
      } catch {
        // Unsupported formats raise the element's "error" event, handled below.
      }
    },
    [audio, ensureGraph],
  );

  const stopTail = useCallback(() => {
    const tail = tailRef.current;
    if (!tail) return;
    tail.el.pause();
    const ctx = ctxRef.current;
    if (ctx) {
      tail.gain.gain.cancelScheduledValues(ctx.currentTime);
      tail.gain.gain.setValueAtTime(0, ctx.currentTime);
    }
  }, []);

  /** Hands the ending song to the tail deck and fades the next one in over it. */
  const startCrossfade = useCallback(
    async (nextId: string) => {
      fadingRef.current = true;
      const ctx = ctxRef.current;
      const tail = tailRef.current;
      const main = mainGainRef.current;
      const url = objectUrlRef.current;
      const seq = loadSeqRef.current;
      if (!ctx || !tail || !main || !url) return; // the song simply ends
      const el = tail.el;
      const fade = Math.max(
        1,
        Math.min(crossfadeRef.current, (trimOf(currentIdRef.current)?.to ?? (audio.duration || 0)) - audio.currentTime),
      );
      window.clearTimeout(tail.timer);
      if (tail.url && tail.url !== url) URL.revokeObjectURL(tail.url);
      tail.url = null;
      try {
        tail.gain.gain.cancelScheduledValues(ctx.currentTime);
        tail.gain.gain.setValueAtTime(0, ctx.currentTime);
        el.src = url;
        el.playbackRate = audio.playbackRate;
        el.volume = audio.volume;
        el.muted = audio.muted;
        el.currentTime = audio.currentTime + 0.25;
        await el.play();
        if (Math.abs(audio.currentTime - el.currentTime) > 0.04) {
          await new Promise<void>((resolve) => {
            let done = false;
            const finish = () => {
              if (done) return;
              done = true;
              el.removeEventListener("seeked", finish);
              resolve();
            };
            el.addEventListener("seeked", finish);
            el.currentTime = audio.currentTime + 0.05;
            window.setTimeout(finish, 500);
          });
        }
      } catch {
        el.pause();
        return; // e.g. the browser blocked a second player: the song ends normally
      }
      if (seq !== loadSeqRef.current || audio.paused) {
        stopTail();
        return;
      }
      // A very short overlap of the same song, then the tail carries the ending alone.
      chainRef.current?.handOver();
      const X = 0.08;
      const t0 = ctx.currentTime;
      tail.gain.gain.setValueAtTime(0, t0);
      tail.gain.gain.linearRampToValueAtTime(1, t0 + X);
      tail.gain.gain.linearRampToValueAtTime(0, t0 + X + fade);
      main.gain.cancelScheduledValues(t0);
      main.gain.setValueAtTime(main.gain.value, t0);
      main.gain.linearRampToValueAtTime(0, t0 + X);
      tail.url = url;
      objectUrlRef.current = null; // the tail owns this URL now
      tail.timer = window.setTimeout(
        () => {
          el.pause();
          el.removeAttribute("src");
          el.load();
          if (tail.url) URL.revokeObjectURL(tail.url);
          tail.url = null;
        },
        (X + fade) * 1000 + 300,
      );
      await new Promise((r) => window.setTimeout(r, X * 1000 + 20));
      if (seq !== loadSeqRef.current) return; // the user already picked another song
      void playTrack(nextId, fade);
    },
    [audio, playTrack, stopTail],
  );

  // ---- Listening stats
  const flushStats = useCallback(() => {
    listenRef.current.unsaved = 0;
    try {
      localStorage.setItem(STATS_KEY, JSON.stringify(statsRef.current));
    } catch {
      // Stats just won't persist.
    }
    saveHistory();
    setStatsTick((n) => n + 1);
  }, []);

  const recordListen = useCallback((id: string, secs: number) => {
    const track = tracksRef.current.find((t) => t.id === id);
    if (!track) return;
    const s = statsRef.current;
    const entry =
      s.tracks[id] ??
      (s.tracks[id] = { plays: 0, seconds: 0, last: 0, title: "", artist: "", album: "" });
    entry.seconds += secs;
    entry.last = Date.now();
    entry.title = track.meta.title;
    entry.artist = track.meta.artist;
    entry.album = track.meta.album ?? "";
    const k = dayKey();
    s.days[k] = (s.days[k] ?? 0) + secs;
    addListenSeconds(id, track.meta, secs);
  }, []);

  const resetStats = useCallback(() => {
    statsRef.current = freshStats();
    clearHistory();
    flushStats();
  }, [flushStats]);

  const pickNext = useCallback((dir: 1 | -1, auto: boolean): string | null => {
    // Primero lo que el usuario puso en cola.
    if (dir === 1 && upNextRef.current.length) {
      const known = new Set(tracksRef.current.map((t) => t.id));
      const rest = upNextRef.current.filter((x) => known.has(x) && x !== currentIdRef.current);
      const id = rest.shift() ?? null;
      upNextRef.current = rest;
      setUpNext(rest);
      if (id) return id;
    }
    const list = playOrderRef.current;
    if (list.length === 0) return null;
    const idx = list.findIndex((t) => t.id === currentIdRef.current);
    let n = idx + dir;
    if (n >= list.length) {
      if (repeatRef.current === "all" || !auto) n = 0;
      else return null;
    }
    if (n < 0) n = list.length - 1;
    return list[n].id;
  }, []);

  /** ¿Seguirá otra canción sola al terminar esta? (sin tocar la cola) */
  const peekNext = useCallback((): boolean => {
    if (upNextRef.current.some((x) => x !== currentIdRef.current && tracksRef.current.some((t) => t.id === x))) return true;
    const list = playOrderRef.current;
    const i = list.findIndex((t) => t.id === currentIdRef.current);
    return list.length > 0 && (i + 1 < list.length || repeatRef.current === "all");
  }, []);

  const next = useCallback(() => {
    const id = pickNext(1, false);
    if (id) void playTrack(id);
  }, [pickNext, playTrack]);

  const previous = useCallback(() => {
    const start = trimOf(currentIdRef.current)?.from ?? 0;
    if (audio.currentTime - start > 3) {
      audio.currentTime = start;
      return;
    }
    const id = pickNext(-1, false);
    if (id) void playTrack(id);
  }, [audio, pickNext, playTrack]);

  const togglePlay = useCallback((via?: unknown) => {
    if (!currentIdRef.current) {
      const list = playOrderRef.current;
      if (list.length === 0) return;
      const first = list[0];
      void playTrack(first.id);
      return;
    }
    if (audio.paused) {
      ensureGraph();
      const id = currentIdRef.current;
      // La canción guardada aún no tiene archivo (la conversión al abrir no terminó o falló
      // en silencio): se carga de verdad, con aviso si falla, y sigue donde se quedó.
      if (cuedRef.current === id && !audio.getAttribute("src")) {
        const at = cueAtRef.current;
        if (at > 1) {
          audio.addEventListener(
            "loadedmetadata",
            () => {
              if (currentIdRef.current === id) audio.currentTime = at;
            },
            { once: true },
          );
        }
        void playTrack(id);
        return;
      }
      // El botón cambia al instante; el sonido llega en cuanto el teléfono lo tiene listo.
      playReqRef.current = { t: performance.now(), via: typeof via === "string" ? via : "app" };
      setIsPlaying(true);
      audio.play().catch(() => {
        playReqRef.current = null;
        setIsPlaying(!audio.paused);
      });
    } else {
      audio.pause();
      stopTail();
    }
  }, [audio, ensureGraph, playTrack, stopTail]);

  /** Botones de la notificación / pantalla de bloqueo: "play" solo reproduce y "pause" solo pausa. */
  const playFromSession = useCallback(() => {
    if (audio.paused) togglePlay("notificación");
  }, [audio, togglePlay]);
  const pauseFromSession = useCallback(() => {
    if (!audio.paused) togglePlay("notificación");
  }, [audio, togglePlay]);

  const seek = useCallback(
    (t: number) => {
      if (!Number.isFinite(t)) return;
      // Lo que se ve empieza en 0:00 aunque el archivo traiga una intro que se salta.
      const file = toFile(trimOf(currentIdRef.current), t);
      audio.currentTime = file;
      setCurrentTime(file);
    },
    [audio],
  );
  /** Igual, pero con el segundo del archivo (las letras que vienen dentro de él). */
  const seekFile = useCallback((t: number) => seek(toView(trimOf(currentIdRef.current), t)), [seek]);

  // ---- Audio element events
  useEffect(() => {
    const onPlay = () => {
      setIsPlaying(true);
      // Ya no está "preparada": si falla a partir de aquí, al recuperarse debe seguir sonando.
      cuedRef.current = null;
      // Local music takes over from the radio.
      if (radio.getAttribute("src")) {
        radio.pause();
        radio.removeAttribute("src");
        radio.load();
        setStation(null);
        setRadioState("off");
      }
    };
    const onPause = () => {
      pausedAtRef.current = Date.now();
      setIsPlaying(false);
      if (listenRef.current.unsaved > 0) flushStats();
    };
    // ---- Recortes: saltar lo que no es canción, justo a tiempo
    let cutTimer = 0;
    /** Devuelve true si acaba de saltar o de terminar la canción. */
    const watchCuts = (id: string): boolean => {
      window.clearTimeout(cutTimer);
      const trim = trimOf(id);
      if (!trim || audio.seeking || audio.readyState < 1) return false;
      const step = stepOf(trim, audio.currentTime);
      if ("jump" in step) {
        audio.currentTime = step.jump;
        setCurrentTime(step.jump);
        return true;
      }
      if ("end" in step) {
        // La cola de una transición ya la lleva el otro reproductor.
        if (fadingRef.current && crossfadeRef.current > 0 && repeatRef.current !== "one" && tailRef.current?.url) return true;
        const last = repeatRef.current !== "one" && (sleepTrackRef.current || !peekNext());
        if (last) {
          audio.pause();
          audio.currentTime = trim.from;
          setCurrentTime(trim.from);
        }
        onEnded();
        return true;
      }
      // «timeupdate» llega unas cuatro veces por segundo: el corte se afina con un aviso exacto.
      const wait = step.next / (audio.playbackRate || 1);
      if (wait < 0.7) {
        cutTimer = window.setTimeout(() => {
          if (currentIdRef.current === id && !audio.paused) watchCuts(id);
        }, wait * 1000);
      }
      return false;
    };
    const onTime = () => {
      const id = currentIdRef.current;
      if (id && !audio.paused && watchCuts(id)) return;
      const now = audio.currentTime;
      // Con la pantalla apagada nadie mira el reloj: redibujar la app cuatro veces por segundo solo
      // gasta batería. Cada pocos segundos basta para guardar por dónde va; al volver se pone al día.
      if (!document.hidden || Math.abs(now - hiddenAtRef.current) >= 5) {
        hiddenAtRef.current = now;
        setCurrentTime(now);
      }
      if (!id || audio.paused) return;

      // Count real listening time (seeks are ignored).
      const L = listenRef.current;
      if (L.id !== id) {
        L.id = id;
        L.lastPos = now;
        L.listened = 0;
        L.counted = false;
      }
      const delta = now - L.lastPos;
      L.lastPos = now;
      const dur = Math.min(audio.duration, trimOf(id)?.to ?? Infinity);
      if (delta > 0 && delta < 1.5) {
        const secs = delta / (audio.playbackRate || 1);
        L.listened += secs;
        L.unsaved += secs;
        recordListen(id, secs);
        if (
          !L.counted &&
          (L.listened >= 30 || (Number.isFinite(dur) && dur > 0 && L.listened >= dur * 0.5))
        ) {
          L.counted = true;
          const entry = statsRef.current.tracks[id];
          if (entry) entry.plays += 1;
          const tr = tracksRef.current.find((t) => t.id === id);
          if (tr) addListenPlay(id, tr.meta);
          flushStats();
        } else if (L.unsaved >= 15) {
          flushStats();
        }
      }

      // Crossfade into the next song.
      const cf = crossfadeRef.current;
      if (
        cf > 0 &&
        !pureRef.current &&
        !fadingRef.current &&
        repeatRef.current !== "one" &&
        !sleepTrackRef.current &&
        Number.isFinite(dur) &&
        dur > cf * 2 &&
        dur - now <= cf &&
        dur - now > 0.4
      ) {
        const nextId = pickNext(1, true);
        if (nextId && nextId !== id) void startCrossfade(nextId);
        else fadingRef.current = true;
      }
    };
    const onDuration = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onPlaying = () => {
      errorStreak.current = 0;
      const req = playReqRef.current;
      if (req) {
        playReqRef.current = null;
        const ms = Math.round(performance.now() - req.t);
        crumb(`play tardó ${ms} ms (${req.via}, audio ${ctxRef.current?.state ?? "sin efectos"})`);
      }
    };
    const onEnded = () => {
      if (sleepTrackRef.current) {
        sleepTrackRef.current = false;
        setSleepAtTrackEnd(false);
        setIsPlaying(false);
        return;
      }
      if (repeatRef.current === "one") {
        audio.currentTime = trimOf(currentIdRef.current)?.from ?? 0;
        void audio.play().catch(() => undefined);
        return;
      }
      const id = pickNext(1, true);
      if (id) void playTrack(id);
      else setIsPlaying(false);
    };
    skipAfterErrorRef.current = (failedId: string) => {
      errorStreak.current += 1;
      if (errorStreak.current < queueRef.current.length) {
        const id = pickNext(1, false);
        if (id && id !== failedId) void playTrack(id);
        else setIsPlaying(false);
      } else {
        setIsPlaying(false);
      }
    };
    const onError = () => {
      const track = tracksRef.current.find(
        (t) => t.id === currentIdRef.current,
      );
      if (!track || !audio.getAttribute("src")) return;
      // Error a mitad de canción por la lectura del archivo: se vuelve a abrir en el mismo
      // punto (hasta 3 veces) sin avisar. Si es el formato (el motor web no sabe
      // decodificar un trozo), reintentar no sirve: va directo al decodificador del teléfono.
      const code = audio.error?.code ?? 0;
      const formatError = code === 3 || code === 4;
      const pos = audio.currentTime || 0;
      const tries = midRetryRef.current.get(track.id) ?? 0;
      if (pos > 2 && tries < 3 && !(formatError && canNativeDecode() && !nativeTriedRef.current.has(track.id))) {
        midRetryRef.current.set(track.id, tries + 1);
        const seq = loadSeqRef.current;
        const cued = cuedRef.current === track.id;
        const prev = objectUrlRef.current;
        const url = prev && !prev.startsWith("blob:") ? prev : playUrl(track);
        if (prev && prev !== url && prev.startsWith("blob:")) URL.revokeObjectURL(prev);
        window.setTimeout(() => {
          if (seq !== loadSeqRef.current || currentIdRef.current !== track.id) return;
          objectUrlRef.current = url;
          audio.src = url;
          audio.addEventListener("loadedmetadata", () => { audio.currentTime = pos; }, { once: true });
          if (!cued) void audio.play().catch(() => undefined);
        }, 300 * (tries + 1));
        return;
      }
      // En Android, antes de saltarla: que la decodifique el teléfono con su propio códec.
      if (canNativeDecode() && !nativeTriedRef.current.has(track.id)) {
        nativeTriedRef.current.add(track.id);
        if (formatError) rememberNative(track);
        forgetDecoded(track);
        const seq = loadSeqRef.current;
        const cued = cuedRef.current === track.id;
        const at = audio.currentTime || 0;
        void nativePlayableUrl(track).then(
          (url) => {
            if (seq !== loadSeqRef.current || currentIdRef.current !== track.id) return;
            objectUrlRef.current = url;
            audio.src = url;
            if (at > 0) {
              audio.addEventListener("loadedmetadata", () => { audio.currentTime = at; }, { once: true });
            }
            if (!cued) void audio.play().catch(() => undefined);
          },
          (e) => {
            if (seq !== loadSeqRef.current) return;
            toast.error(`No se puede reproducir: ${track.meta.title}`, { description: decodeErrorText(e, track) });
            skipAfterErrorRef.current(track.id);
          },
        );
        return;
      }
      errorStreak.current += 1;
      toast.error(`Formato no compatible: ${track.file.name}`, {
        description: `Tu navegador no puede reproducir ${track.meta.codec}.`,
      });
      if (errorStreak.current < queueRef.current.length) {
        const id = pickNext(1, false);
        if (id && id !== track.id) void playTrack(id);
        else setIsPlaying(false);
      } else {
        setIsPlaying(false);
      }
    };
    audio.addEventListener("play", onPlay);
    audio.addEventListener("pause", onPause);
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("durationchange", onDuration);
    audio.addEventListener("loadedmetadata", onDuration);
    audio.addEventListener("playing", onPlaying);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("error", onError);
    return () => {
      window.clearTimeout(cutTimer);
      audio.removeEventListener("play", onPlay);
      audio.removeEventListener("pause", onPause);
      audio.removeEventListener("timeupdate", onTime);
      audio.removeEventListener("durationchange", onDuration);
      audio.removeEventListener("loadedmetadata", onDuration);
      audio.removeEventListener("playing", onPlaying);
      audio.removeEventListener("ended", onEnded);
      audio.removeEventListener("error", onError);
    };
  }, [audio, radio, pickNext, peekNext, playTrack, startCrossfade, recordListen, flushStats]);

  useEffect(() => {
    audio.volume = volume;
    audio.muted = muted;
    radio.volume = volume;
    radio.muted = muted;
    const tail = tailRef.current;
    if (tail) {
      tail.el.volume = volume;
      tail.el.muted = muted;
    }
  }, [audio, radio, volume, muted]);

  useEffect(() => {
    const settings: Settings = { volume, shuffle, repeat, rate, eq, tone, crossfade };
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Storage can be unavailable (private mode): settings just won't persist.
    }
  }, [volume, shuffle, repeat, rate, eq, tone, crossfade]);

  useEffect(() => {
    try {
      localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(playlists));
    } catch {
      // Playlists just won't persist.
    }
  }, [playlists]);

  useEffect(() => {
    try {
      localStorage.setItem(FAVS_KEY, JSON.stringify(favorites));
    } catch {
      // Favorites just won't persist.
    }
  }, [favorites]);

  const toggleFavorite = useCallback((id: string) => {
    setFavorites((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  // ---- Ratings (1–5 stars)
  useEffect(() => {
    try {
      localStorage.setItem(RATINGS_KEY, JSON.stringify(ratings));
    } catch {
      // Ratings just won't persist.
    }
  }, [ratings]);

  const setRating = useCallback((id: string, stars: number) => {
    setRatings((prev) => {
      const next = { ...prev };
      if (stars > 0) next[id] = Math.min(5, Math.round(stars));
      else delete next[id];
      return next;
    });
  }, []);

  // ---- Play a list from the library menu (album, genre, folder…)
  const playFrom = useCallback(
    (ids: string[], startId: string | null, name: string, shuffleAll = false) => {
      if (ids.length === 0) return;
      setContext({ name, trackIds: ids });
      setActiveListState("ctx");
      activeListRef.current = "ctx";
      queueRef.current = ids
        .map((id) => tracksRef.current.find((t) => t.id === id))
        .filter((t): t is Track => !!t);
      const first = startId ?? (shuffleAll ? ids[Math.floor(Math.random() * ids.length)] : ids[0]);
      if (shuffleAll || shuffleRef.current) {
        shuffleRef.current = true;
        setShuffleState(true);
        const order = makeShuffleOrder(ids, first);
        setShuffleOrder(order);
        const byId = new Map(queueRef.current.map((t) => [t.id, t]));
        playOrderRef.current = order.map((id) => byId.get(id)).filter((t): t is Track => !!t);
      } else {
        playOrderRef.current = queueRef.current;
      }
      void playTrack(first);
    },
    [playTrack],
  );

  // ---- Cola manual ("A continuación")
  const playNextTrack = useCallback((id: string) => {
    const rest = [id, ...upNextRef.current.filter((x) => x !== id)];
    upNextRef.current = rest;
    setUpNext(rest);
  }, []);
  const addToUpNext = useCallback((id: string) => {
    const rest = [...upNextRef.current.filter((x) => x !== id), id];
    upNextRef.current = rest;
    setUpNext(rest);
  }, []);
  const removeFromUpNext = useCallback((id: string) => {
    const rest = upNextRef.current.filter((x) => x !== id);
    upNextRef.current = rest;
    setUpNext(rest);
  }, []);
  const clearUpNext = useCallback(() => {
    upNextRef.current = [];
    setUpNext([]);
  }, []);

  const removeFromContext = useCallback((id: string) => {
    setContext((prev) => (prev ? { ...prev, trackIds: prev.trackIds.filter((x) => x !== id) } : prev));
  }, []);

  // ---- Internet radio (a plain element: many stations don't allow the EQ/visualizer)
  useEffect(() => {
    const onPlaying = () => setRadioState("playing");
    const onWaiting = () => setRadioState((s) => (s === "off" ? s : "loading"));
    const onPause = () => {
      radioPausedAtRef.current = Date.now();
      setRadioState((s) => (s === "off" ? s : "paused"));
    };
    const onError = () => {
      if (!radio.getAttribute("src")) return;
      toast.error("No se pudo reproducir esta emisora", {
        description: "Puede estar fuera de línea. Prueba con otra.",
      });
      radio.removeAttribute("src");
      setRadioState("off");
      setStation(null);
    };
    radio.addEventListener("playing", onPlaying);
    radio.addEventListener("waiting", onWaiting);
    radio.addEventListener("pause", onPause);
    radio.addEventListener("error", onError);
    return () => {
      radio.removeEventListener("playing", onPlaying);
      radio.removeEventListener("waiting", onWaiting);
      radio.removeEventListener("pause", onPause);
      radio.removeEventListener("error", onError);
      radio.pause();
    };
  }, [radio]);

  const playStation = useCallback(
    (st: Station, list?: Station[]) => {
      if (list) radioListRef.current = list;
      audio.pause();
      void restDeck();
      stopTail();
      radio.src = st.url;
      stationRef.current = st;
      setStation(st);
      setRadioState("loading");
      void radio.play().catch(() => undefined);
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: st.name,
          artist: ["Radio en vivo", st.state || st.country].filter(Boolean).join(" · "),
          artwork: st.favicon ? [{ src: st.favicon }] : [],
        });
      }
    },
    [audio, radio, stopTail],
  );

  const toggleRadio = useCallback(() => {
    if (!radio.getAttribute("src")) return;
    if (radio.paused) {
      // Tras una pausa larga se vuelve a conectar: así suena lo de ahora y no lo que quedó guardado.
      const st = stationRef.current;
      if (st && Date.now() - radioPausedAtRef.current > 10000) {
        radio.src = st.url;
        setRadioState("loading");
      }
      void radio.play().catch(() => undefined);
    } else radio.pause();
  }, [radio]);

  /** Pasa a la emisora vecina del dial (da la vuelta al llegar al final). */
  const stepStation = useCallback(
    (dir: 1 | -1) => {
      const list = radioListRef.current;
      const i = list.findIndex((s) => s.id === stationRef.current?.id);
      if (i === -1 || list.length < 2) return;
      playStation(list[(i + dir + list.length) % list.length]);
    },
    [playStation],
  );

  const stopRadio = useCallback(() => {
    radio.pause();
    radio.removeAttribute("src");
    radio.load();
    setStation(null);
    setRadioState("off");
  }, [radio]);

  useEffect(() => {
    try {
      localStorage.setItem(STATIONS_KEY, JSON.stringify(savedStations));
    } catch {
      // Stations just won't persist.
    }
  }, [savedStations]);

  const toggleSaveStation = useCallback((st: Station) => {
    setSavedStations((prev) =>
      prev.some((s) => s.id === st.id) ? prev.filter((s) => s.id !== st.id) : [...prev, st],
    );
  }, []);

  useEffect(() => {
    return () => {
      audio.pause();
      tailRef.current?.el.pause();
    };
  }, [audio]);

  // ---- Última canción: se guarda al cambiar de canción, cada pocos segundos y al pausar,
  // y al abrir la app se deja preparada (en pausa) en el mismo punto y con la misma lista.
  const lastSavedRef = useRef({ id: "", t: -10 });
  useEffect(() => {
    if (!ready) return;
    if (!currentId) return;
    const moved = Math.abs(currentTime - lastSavedRef.current.t) >= 4;
    if (currentId === lastSavedRef.current.id && !moved && isPlaying) return;
    lastSavedRef.current = { id: currentId, t: currentTime };
    try {
      localStorage.setItem(
        LAST_KEY,
        JSON.stringify({ id: currentId, time: currentTime, list: activeList, context }),
      );
    } catch {
      // Sin espacio: no pasa nada.
    }
  }, [ready, currentId, currentTime, isPlaying, activeList, context]);

  const cueLast = useCallback(
    (list: Track[]) => {
      const saved = loadJson<{ id?: string; time?: number; list?: string; context?: { name: string; trackIds: string[] } | null }>(
        LAST_KEY,
        {},
        (v) => !!v && typeof v === "object",
      );
      const track = saved.id ? list.find((t) => t.id === saved.id) : undefined;
      if (!track) return;
      const ids = new Set(list.map((t) => t.id));
      if (saved.list === "ctx" && saved.context?.trackIds?.length) {
        setContext({ name: saved.context.name, trackIds: saved.context.trackIds.filter((id) => ids.has(id)) });
        setActiveListState("ctx");
      } else if (saved.list && saved.list !== "ctx") {
        setActiveListState(saved.list);
      }
      // El motor que mande ahora (pudo cambiar mientras se leía la biblioteca).
      const audio = audioRef.current;
      const at = Math.max(trimOf(track.id)?.from ?? 0, Math.min(saved.time ?? 0, (track.meta.duration || 0) - 2));
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
      const load = (url: string) => {
        if (audio !== audioRef.current || currentIdRef.current !== track.id || audio.getAttribute("src")) return;
        objectUrlRef.current = url;
        audio.preload = "metadata";
        audio.src = url;
        audio.defaultPlaybackRate = rateRef.current;
        audio.playbackRate = rateRef.current;
      };
      cuedRef.current = track.id;
      cueAtRef.current = at;
      if (needsNativeDecode(track)) {
        audio.removeAttribute("src");
        void nativePlayableUrl(track, true).then(load, () => undefined);
      } else {
        load(playUrl(track));
      }
      currentIdRef.current = track.id;
      setCurrentId(track.id);
      setDuration(track.meta.duration);
      setCurrentTime(at);
      lastSavedRef.current = { id: track.id, t: at };
      if (at > 0) {
        audio.addEventListener(
          "loadedmetadata",
          () => {
            if (currentIdRef.current === track.id) audio.currentTime = at;
          },
          { once: true },
        );
      }
    },
    [],
  );

  // ---- Restore the saved library
  useEffect(() => {
    let cancelled = false;
    // Primero las portadas mejoradas (si falla, se usan las de los archivos).
    loadHdCovers()
      .catch(() => undefined)
      .then(() => trackStore.loadAll())
      .then((stored) => {
        if (cancelled) return;
        orderRef.current = stored.length
          ? stored[stored.length - 1].order + 1
          : 0;
        const list = stored.map((s) => makeTrack(s.file, s.meta, s.id, s.src));
        setTracks(list);
        cueLast(list);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // ---- Older libraries: read the new tags (genre, year, composer…) once, in the background.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    void (async () => {
      const all = tracksRef.current;
      // Las canciones de carpetas del teléfono ya vienen leídas por Android.
      const stale = all.filter((t) => !t.src && t.meta.metaVersion !== META_VERSION);
      for (const s of stale) {
        if (cancelled) return;
        const old = tracksRef.current.find((t) => t.id === s.id);
        if (!old) continue;
        const fresh = await readTrackMeta(old.file);
        const idx = all.findIndex((t) => t.id === s.id);
        const meta: TrackMeta = {
          ...fresh,
          lyrics: old.meta.lyrics ?? fresh.lyrics,
          folder: old.meta.folder,
          addedAt: old.meta.addedAt ?? Date.now() - (all.length - idx) * 60_000,
        };
        setTracks((prev) => prev.map((t) => (t.id === s.id ? { ...t, ...withEdit(s.id, meta) } : t)));
        trackStore.updateMeta(s.id, meta).catch(() => undefined);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready]);

  // ---- Portadas mejoradas: se guardan por álbum y se ven en todas sus canciones
  const setAlbumCover = useCallback(async (key: string, blob: Blob | null, source = "") => {
    if (blob) await saveHdCover(key, blob, source);
    else await removeHdCover(key);
    setTracks((prev) =>
      prev.map((t) =>
        albumKey(t.meta) === key
          ? { ...t, coverUrl: hdCoverUrl(t.meta) ?? (t.meta.cover ? URL.createObjectURL(t.meta.cover) : undefined) }
          : t,
      ),
    );
  }, []);

  // ---- Lyrics
  const setTrackLyrics = useCallback((id: string, lyrics: Lyrics) => {
    const track = tracksRef.current.find((t) => t.id === id);
    if (!track) return;
    const meta = { ...track.meta, lyrics };
    setTracks((prev) => prev.map((t) => (t.id === id ? { ...t, meta } : t)));
    trackStore.updateMeta(id, rawMeta(track, meta)).catch(() => undefined);
  }, []);

  // ---- Editar etiquetas (solo en JJMusik; `null` = volver a las del archivo)
  const editTags = useCallback(
    async (changes: { id: string; tags: Tags | null; cover?: Blob; coverSource?: string }[]): Promise<boolean> => {
      const next = new Map<string, Track>();
      const store: [string, Tags | null][] = [];
      for (const c of changes) {
        const t = tracksRef.current.find((x) => x.id === c.id);
        if (!t) continue;
        const file = t.original ?? tagsOf(t.meta);
        const tags = c.tags && !sameTags(c.tags, file) ? c.tags : null;
        store.push([t.id, tags]);
        const meta: TrackMeta = { ...t.meta, ...file, ...(tags ?? {}) };
        const from = albumKey(t.meta);
        const to = albumKey(meta);
        try {
          if (c.cover) await saveHdCover(to, c.cover, c.coverSource ?? "");
          else await carryHdCover(from, to);
        } catch {
          // La portada no se pudo guardar; las etiquetas sí.
        }
        const { original: _, ...rest } = t;
        next.set(t.id, { ...rest, meta, ...(tags ? { original: file } : {}) });
        const s = statsRef.current.tracks[t.id];
        if (s) Object.assign(s, { title: meta.title, artist: meta.artist, album: meta.album });
        renameInHistory(t.id, meta);
      }
      if (!next.size) return true;
      const ok = putEdits(store);
      const keys = new Set([...next.values()].map((t) => albumKey(t.meta)));
      const apply = (t: Track): Track => {
        const n = next.get(t.id) ?? t;
        // Una portada nueva se ve en todas las canciones de ese álbum.
        if (n === t && !keys.has(albumKey(t.meta))) return t;
        const hd = hdCoverUrl(n.meta);
        if (hd) return hd === n.coverUrl ? n : { ...n, coverUrl: hd };
        return hdCoverUrl(t.meta) === t.coverUrl && t.coverUrl
          ? { ...n, coverUrl: n.meta.cover ? URL.createObjectURL(n.meta.cover) : undefined }
          : n;
      };
      tracksRef.current = tracksRef.current.map(apply);
      setTracks((prev) => prev.map(apply));
      flushStats();
      return ok;
    },
    [flushStats],
  );

  // ---- Copia de seguridad
  const applyPlaced = useCallback(
    (r: Placed) => {
      setFavorites(r.favorites);
      setPlaylists(r.playlists);
      setRatings(r.ratings);
      for (const [id, t] of r.plays) {
        const s = statsRef.current.tracks;
        const mine = s[id];
        s[id] = mine ? { ...mine, plays: Math.max(mine.plays, t.plays), seconds: Math.max(mine.seconds, t.seconds), last: Math.max(mine.last, t.last) } : t;
      }
      savePending(r.pending);
      // Lo que el usuario ya editó aquí manda sobre la copia.
      const cuts = r.trims.filter(([id]) => !trimOf(id));
      if (cuts.length) setTrims(cuts);
      const tags = r.tags.filter(([id]) => !tracksRef.current.find((x) => x.id === id)?.original);
      if (tags.length) void editTags(tags.map(([id, t]) => ({ id, tags: t })));
      else flushStats();
    },
    [editTags, flushStats],
  );
  const favoritesRef = useRef(favorites);
  favoritesRef.current = favorites;
  const ratingsRef = useRef(ratings);
  ratingsRef.current = ratings;

  /** Suma una copia de seguridad a lo que ya hay. */
  const importBackup = useCallback(
    (b: Backup) => {
      const now = { favorites: favoritesRef.current, playlists: playlistsRef.current, ratings: ratingsRef.current };
      const r = place(toPending(b), tracksRef.current, now);
      const st = statsRef.current;
      st.since = Math.min(st.since, b.stats.since || st.since);
      for (const [k, n] of Object.entries(b.stats.days)) st.days[k] = Math.max(st.days[k] ?? 0, n);
      restoreHistory(b, matchSongs(b.songs, Object.keys(b.songs), tracksRef.current));
      setSavedStations((prev) => [...prev, ...b.stations.filter((s) => !prev.some((x) => x.id === s.id))]);
      mergeRecent(b.recentStations);
      applyPlaced(r);
      return { found: r.found, missing: r.missing };
    },
    [applyPlaced],
  );

  // En un teléfono nuevo la copia puede llegar antes que la música: lo que falte se coloca
  // solo cuando aparezcan sus canciones.
  useEffect(() => {
    if (!ready || tracks.length === 0) return;
    const timer = window.setTimeout(() => {
      const p = readPending();
      if (!p) return;
      const r = place(p, tracksRef.current, { favorites: favoritesRef.current, playlists: playlistsRef.current, ratings: ratingsRef.current });
      if (r.fresh) applyPlaced(r);
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [ready, tracks.length, applyPlaced]);

  /** Atrasa (+) o adelanta (−) la letra de una canción, en ms. */
  const shiftLyrics = useCallback(
    (id: string, ms: number) => {
      const lyrics = tracksRef.current.find((t) => t.id === id)?.meta.lyrics;
      if (!lyrics) return;
      const shift = Math.max(-10_000, Math.min(10_000, Math.round(ms)));
      setTrackLyrics(id, { ...lyrics, shift: shift || undefined });
    },
    [setTrackLyrics],
  );

  const loadLrcFile = useCallback(
    async (id: string, file: File) => {
      const lyrics = lyricsFromText(await file.text(), "lrc");
      if (!lyrics) {
        toast.error("Ese archivo no tiene letra");
        return;
      }
      setTrackLyrics(id, lyrics);
      toast.success("Letra cargada");
    },
    [setTrackLyrics],
  );

  const searchLyrics = useCallback(
    async (id: string) => {
      const track = tracksRef.current.find((t) => t.id === id);
      if (!track) return;
      setLyricsSearching(true);
      try {
        const found = await fetchLyrics({
          title: track.meta.title,
          artist: track.meta.artist,
          album: track.meta.album,
          duration: track.meta.duration,
        });
        if (!found) {
          toast("No encontré letra para esta canción");
        } else {
          setTrackLyrics(id, found);
          if (!found.lines) toast("Encontré la letra, pero sin sincronizar");
        }
      } catch {
        toast.error("No pude buscar la letra en línea", {
          description: "Revisa tu conexión e inténtalo de nuevo.",
        });
      } finally {
        setLyricsSearching(false);
      }
    },
    [setTrackLyrics],
  );

  const translateLyrics = useCallback(
    async (id: string, lang: string, email?: string): Promise<boolean> => {
      const track = tracksRef.current.find((t) => t.id === id);
      const lyrics = track?.meta.lyrics;
      if (!track || !lyrics) return false;
      const source = lyrics.lines
        ? lyrics.lines.map((l) => l.text)
        : (lyrics.plain ?? "").split("\n");
      setTranslating({ done: 0, total: 1 });
      try {
        const result = await translateLines(source, {
          target: lang,
          email,
          onProgress: (done, total) => setTranslating({ done, total }),
        });
        const latest =
          tracksRef.current.find((t) => t.id === id)?.meta.lyrics ?? lyrics;
        setTrackLyrics(id, {
          ...latest,
          translations: { ...latest.translations, [lang]: result },
        });
        toast.success("Letra traducida");
        return true;
      } catch (e) {
        const reason = e instanceof TranslateError ? e.reason : "network";
        if (reason === "quota") {
          toast.error("Se acabó el límite diario de traducción gratuita", {
            description:
              "Prueba mañana o añade un correo en el panel de traducción para ampliar el límite.",
          });
        } else if (reason === "same") {
          toast("La letra ya está en ese idioma");
        } else {
          toast.error("No pude traducir la letra", {
            description: "Revisa tu conexión e inténtalo de nuevo.",
          });
        }
        return false;
      } finally {
        setTranslating(null);
      }
    },
    [setTrackLyrics],
  );

  // ---- Playlists
  const setActiveList = useCallback((id: string) => {
    setActiveListState(id);
  }, []);

  const createPlaylist = useCallback((name: string, firstTrackId?: string) => {
    const id = `pl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    setPlaylists((prev) => [
      ...prev,
      {
        id,
        name: name.trim() || "Nueva lista",
        trackIds: firstTrackId ? [firstTrackId] : [],
      },
    ]);
    return id;
  }, []);

  const renamePlaylist = useCallback((id: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    setPlaylists((prev) =>
      prev.map((p) => (p.id === id ? { ...p, name: clean } : p)),
    );
  }, []);

  const deletePlaylist = useCallback((id: string) => {
    setPlaylists((prev) => prev.filter((p) => p.id !== id));
    setActiveListState((cur) => (cur === id ? "all" : cur));
  }, []);

  const toggleInPlaylist = useCallback((playlistId: string, trackId: string) => {
    setPlaylists((prev) =>
      prev.map((p) =>
        p.id !== playlistId
          ? p
          : {
              ...p,
              trackIds: p.trackIds.includes(trackId)
                ? p.trackIds.filter((t) => t !== trackId)
                : [...p.trackIds, trackId],
            },
      ),
    );
  }, []);

  // ---- Library management
  const addFiles = useCallback(
    async (files: File[]) => {
      const lrcFiles = files.filter(isLrcFile);
      const audioFiles = files
        .filter(isAudioFile)
        .sort((a, b) =>
          (a.webkitRelativePath || a.name).localeCompare(
            b.webkitRelativePath || b.name,
            undefined,
            { numeric: true },
          ),
        );
      if (audioFiles.length === 0 && lrcFiles.length === 0) {
        toast.error("No encontré archivos de audio", {
          description: "Prueba con FLAC, MP3, WAV, OGG, Opus, M4A, AIFF…",
        });
        return;
      }
      setLoading((n) => n + audioFiles.length);
      const seen = new Set(tracksRef.current.map((t) => t.id));
      const added: Track[] = [];
      for (const file of audioFiles) {
        const id = `${file.name}-${file.size}-${file.lastModified}`;
        if (seen.has(id)) {
          setLoading((n) => n - 1);
          continue;
        }
        seen.add(id);
        const meta: TrackMeta = {
          ...(await readTrackMeta(file)),
          folder: folderOf(file),
          addedAt: Date.now(),
        };
        const track = makeTrack(file, meta);
        added.push(track);
        tracksRef.current = [...tracksRef.current, track];
        setTracks((prev) => [...prev, track]);
        const order = orderRef.current++;
        trackStore.put({ id: track.id, order, file, meta }).catch(() => {
          // Not persisted (quota or private mode); it still plays this session.
        });
        setLoading((n) => n - 1);
      }

      // New songs also join the playlist that is open.
      const listId = activeListRef.current;
      if (listId !== "all" && added.length > 0) {
        setPlaylists((prev) =>
          prev.map((p) =>
            p.id === listId
              ? {
                  ...p,
                  trackIds: [
                    ...p.trackIds,
                    ...added
                      .map((t) => t.id)
                      .filter((id) => !p.trackIds.includes(id)),
                  ],
                }
              : p,
          ),
        );
      }

      // .lrc files are matched to songs by name.
      let lrcApplied = 0;
      for (const lrc of lrcFiles) {
        const target = tracksRef.current.find(
          (t) => baseName(t.file.name) === baseName(lrc.name),
        );
        const lyrics = target
          ? lyricsFromText(await lrc.text(), "lrc")
          : null;
        if (target && lyrics) {
          setTrackLyrics(target.id, lyrics);
          lrcApplied += 1;
        }
      }
      if (lrcFiles.length > 0) {
        if (lrcApplied > 0) {
          toast.success(
            `Letra cargada para ${lrcApplied} canción${lrcApplied > 1 ? "es" : ""}`,
          );
        } else {
          toast("Ningún .lrc coincide con el nombre de tus canciones");
        }
      }

      if (audioFiles.length > 0 && added.length === 0) {
        toast("Esas canciones ya estaban en la lista");
      } else if (added.length > 0 && !currentIdRef.current) {
        void playTrack(added[0].id);
      }
    },
    [playTrack, setTrackLyrics],
  );

  /** Removes a song from the library (and from every playlist). */
  const removeTrack = useCallback(
    (id: string) => {
      const track = tracksRef.current.find((t) => t.id === id);
      if (!track) return;
      if (id === currentIdRef.current) {
        const nextId = pickNext(1, false);
        if (nextId && nextId !== id) {
          void playTrack(nextId);
        } else {
          audio.pause();
          audio.removeAttribute("src");
          audio.load();
          currentIdRef.current = null;
          setCurrentId(null);
          setCurrentTime(0);
          setDuration(0);
        }
      }
      if (track.coverUrl) URL.revokeObjectURL(track.coverUrl);
      setTracks((prev) => prev.filter((t) => t.id !== id));
      setPlaylists((prev) =>
        prev.map((p) => ({
          ...p,
          trackIds: p.trackIds.filter((t) => t !== id),
        })),
      );
      trackStore.remove(id).catch(() => undefined);
    },
    [audio, pickNext, playTrack],
  );

  /** Añade canciones ya leídas (carpetas del teléfono), sin reproducirlas. */
  const addExternalTracks = useCallback((items: ExternalTrack[]) => {
    const seen = new Set(tracksRef.current.map((t) => t.id));
    const fresh = items.filter((i) => !seen.has(i.id)).map((i) => makeTrack(i.file, i.meta, i.id, i.src));
    if (fresh.length === 0) return 0;
    tracksRef.current = [...tracksRef.current, ...fresh];
    setTracks((prev) => [...prev, ...fresh]);
    for (const t of fresh) {
      const order = orderRef.current++;
      trackStore.put({ id: t.id, order, file: t.file, meta: rawMeta(t), src: t.src }).catch(() => undefined);
    }
    return fresh.length;
  }, []);

  /** Quita varias canciones de una vez (p. ej. al olvidar una carpeta del teléfono). */
  const removeTracks = useCallback(
    (ids: string[]) => {
      const gone = new Set(ids.filter((id) => tracksRef.current.some((t) => t.id === id)));
      if (gone.size === 0) return;
      const curId = currentIdRef.current;
      if (curId && gone.has(curId)) {
        audio.pause();
        audio.removeAttribute("src");
        audio.load();
        currentIdRef.current = null;
        setCurrentId(null);
        setCurrentTime(0);
        setDuration(0);
      }
      for (const t of tracksRef.current) {
        if (gone.has(t.id) && t.coverUrl) URL.revokeObjectURL(t.coverUrl);
      }
      tracksRef.current = tracksRef.current.filter((t) => !gone.has(t.id));
      setTracks((prev) => prev.filter((t) => !gone.has(t.id)));
      setPlaylists((prev) =>
        prev.map((p) => ({ ...p, trackIds: p.trackIds.filter((t) => !gone.has(t)) })),
      );
      gone.forEach((id) => trackStore.remove(id).catch(() => undefined));
    },
    [audio],
  );

  const clearLibrary = useCallback(() => {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    tracksRef.current.forEach((t) => {
      if (t.coverUrl) URL.revokeObjectURL(t.coverUrl);
    });
    currentIdRef.current = null;
    setCurrentId(null);
    setCurrentTime(0);
    setDuration(0);
    setTracks([]);
    setPlaylists((prev) => prev.map((p) => ({ ...p, trackIds: [] })));
    orderRef.current = 0;
    trackStore.clear().catch(() => undefined);
  }, [audio]);

  /** Reorders the active list (indices refer to the list as shown). */
  const moveTrack = useCallback((from: number, to: number) => {
    if (from === to) return;
    const list = [...queueRef.current];
    const [item] = list.splice(from, 1);
    if (!item) return;
    list.splice(to, 0, item);
    const ids = list.map((t) => t.id);
    const listId = activeListRef.current;
    if (listId === "all") {
      setTracks(list);
      trackStore.saveOrder(ids).catch(() => undefined);
    } else if (listId === "fav") {
      setFavorites(ids);
    } else if (listId === "ctx") {
      setContext((prev) => (prev ? { ...prev, trackIds: ids } : prev));
    } else {
      setPlaylists((prev) =>
        prev.map((p) => (p.id === listId ? { ...p, trackIds: ids } : p)),
      );
    }
  }, []);

  // ---- Settings setters
  const setRate = useCallback(
    (r: number) => {
      setRateState(r);
      audio.defaultPlaybackRate = r;
      audio.playbackRate = r;
    },
    [audio],
  );

  useEffect(() => {
    audio.defaultPlaybackRate = rate;
    audio.playbackRate = rate;
  }, [audio, rate]);

  const setEqBand = useCallback((index: number, gain: number) => {
    setEq((prev) => prev.map((g, i) => (i === index ? gain : g)));
  }, []);

  const applyEq = useCallback((gains: number[]) => {
    if (gains.length === EQ_BANDS.length) setEq(gains);
  }, []);

  const setTone = useCallback((patch: Partial<Tone>) => {
    setToneState((prev) => ({ ...prev, ...patch }));
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"));
  }, []);

  // ---- Sleep timer (fades out over the last seconds)
  const setSleep = useCallback((option: SleepOption) => {
    if (option === "track") {
      setSleepEnd(null);
      setSleepAtTrackEnd(true);
    } else if (typeof option === "number") {
      setSleepAtTrackEnd(false);
      setSleepEnd(Date.now() + option * 60_000);
    } else {
      setSleepAtTrackEnd(false);
      setSleepEnd(null);
    }
  }, []);

  useEffect(() => {
    if (sleepEnd === null) {
      setSleepLeft(0);
      return;
    }
    const tick = () => {
      const left = (sleepEnd - Date.now()) / 1000;
      if (left <= 0) {
        const onRadio = !!radio.getAttribute("src") && !radio.paused;
        audio.pause();
        if (onRadio) radio.pause();
        audio.volume = volumeRef.current;
        radio.volume = volumeRef.current;
        setSleepEnd(null);
        toast(onRadio ? "Temporizador terminado: radio en pausa" : "Temporizador terminado: música en pausa");
        return;
      }
      setSleepLeft(Math.ceil(left));
      if (left <= FADE_SECONDS) {
        audio.volume = volumeRef.current * (left / FADE_SECONDS);
        radio.volume = audio.volume;
      }
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => {
      window.clearInterval(timer);
      audio.volume = volumeRef.current;
      radio.volume = volumeRef.current;
    };
  }, [sleepEnd, audio, radio]);

  /** Segundo exacto en este instante (`currentTime` solo cambia unas cuatro veces por segundo). */
  const positionNow = useCallback(() => toView(trimOf(currentIdRef.current), audio.currentTime), [audio]);
  /** Lo mismo, sin contar los recortes: el segundo del archivo. */
  const positionFile = useCallback(() => audio.currentTime, [audio]);
  mediaTrims.set(audio, () => trimOf(currentIdRef.current));

  // ---- Efectos: tono y sonido envolvente
  const [fx, setFxState] = useState<FxSettings>(readFx);
  const setFx = useCallback((patch: Partial<FxSettings>) => {
    setFxState((prev) => {
      const next = { ...prev, ...patch };
      saveFx(next);
      return next;
    });
  }, []);
  useEffect(() => {
    fxRef.current?.space.set(fx.space);
  }, [fx.space, analyser]);
  useEffect(() => {
    fxRef.current?.pitch.set(fx.pitch).catch((e: unknown) => {
      crumb(`tono: ${String(e).slice(0, 120)}`);
      toast.error("Este teléfono no puede cambiar el tono");
      setFx({ pitch: 0 });
    });
  }, [fx.pitch, analyser, setFx]);

  // ---- Mejora inteligente: cada canción con su propio ajuste
  const [enhance, setEnhanceState] = useState<EnhanceSettings>(readEnhance);
  const setEnhance = useCallback((patch: Partial<EnhanceSettings>) => {
    setEnhanceState((prev) => {
      const next = { ...prev, ...patch };
      saveEnhance(next);
      return next;
    });
  }, []);
  /** Mientras se mantiene presionado «Oír original». */
  const [comparing, setComparing] = useState(false);
  /** Última canción que se terminó de medir (o que no se pudo). */
  const [measured, setMeasured] = useState<string | null>(null);
  /** undefined: midiéndola todavía. null: esta canción se deja como está. */
  const recipe = useMemo((): Recipe | null | undefined => {
    if (!enhance.on || !currentId || pure) return undefined;
    // Si ya se había medido, el ajuste está listo desde el primer instante.
    const p = profileOf(currentId);
    return p ? recipeFor(p, enhance.strength) : measured === currentId ? null : undefined;
  }, [enhance, currentId, measured, pure]);
  const appliedRef = useRef<string | null>(null);
  const comparedRef = useRef(false);
  useEffect(() => {
    if (!enhance.on || !currentId || station || pure) return;
    const ctrl = new AbortController();
    const track = tracksRef.current.find((t) => t.id === currentId);
    if (!track) return;
    // Un respiro para que la canción empiece a sonar antes de ponerse a medir.
    const timer = window.setTimeout(
      () => {
        measureTrack(track, ctrl.signal)
          .catch(() => null)
          .then(() => {
            if (ctrl.signal.aborted) return;
            setMeasured(currentId);
            // La que sigue se mide ya: así empieza con su ajuste puesto desde el primer segundo.
            const up = upNextRef.current.find((x) => x !== currentId);
            const list = playOrderRef.current;
            const after = up ? tracksRef.current.find((t) => t.id === up) : list[list.findIndex((t) => t.id === currentId) + 1];
            if (after && !heavyDecode(after)) void measureTrack(after, ctrl.signal).catch(() => undefined);
          });
      },
      profileOf(currentId) ? 0 : 600,
    );
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [enhance.on, currentId, station, pure]);
  useEffect(() => {
    const chain = chainRef.current;
    if (!chain) return;
    const fresh = appliedRef.current !== currentId;
    appliedRef.current = currentId;
    if (!enhance.on || comparing) chain.set(null, 0.06);
    // Sin medir todavía, o si no conviene tocarla, suena tal cual.
    else if (!recipe) chain.set(null, fresh ? 0.08 : 0.8);
    // Al cambiar de canción el ajuste entra enseguida; si llega a media canción, poco a poco.
    else chain.set(recipe, fresh || chain.active || comparedRef.current ? 0.1 : 1.5);
    comparedRef.current = comparing;
  }, [enhance.on, comparing, recipe, currentId, analyser]);

  // ---- Recortes
  const trims = useTrims();
  const trim = currentId ? (trims[currentId] ?? null) : null;
  /** Guarda recortes (null los quita). Las letras de internet van con la canción, así que se reajustan. */
  const applyTrims = useCallback(
    (changes: [string, Trim | null][]): boolean => {
      const ok = setTrims(
        changes.map(([id, next]): [string, Trim | null] => {
          const lyrics = tracksRef.current.find((t) => t.id === id)?.meta.lyrics;
          const before = trimOf(id);
          if (lyrics?.source !== "lrclib") return [id, next];
          // Quien ya había atrasado la letra a mano por culpa de la intro no debe quedar con doble ajuste.
          if (next && !before && next.from > 0.5 && (lyrics.shift ?? 0) > 500) {
            const rest = lyrics.shift! - next.from * 1000;
            shiftLyrics(id, rest < 1500 ? 0 : rest);
            return [id, { ...next, shift: lyrics.shift }];
          }
          if (!next && before?.shift) shiftLyrics(id, before.shift);
          return [id, next && before?.shift ? { ...next, shift: before.shift } : next];
        }),
      );
      const id = currentIdRef.current;
      const mine = trimOf(id);
      const at = audio.currentTime;
      // Si estaba parada en algo que se acaba de quitar, vuelve al comienzo de la canción.
      if (id && changes.some(([x]) => x === id) && mine && audio.readyState > 0 && (at < mine.from || at >= (mine.to ?? Infinity))) {
        audio.currentTime = mine.from;
        setCurrentTime(mine.from);
      }
      return ok;
    },
    [audio, shiftLyrics],
  );

  // ---- Media Session (lock screen / headset controls)
  const current = tracks.find((t) => t.id === currentId) ?? null;

  useEffect(() => {
    // Con la radio encendida, el nombre lo pone la emisora; al apagarla vuelve el de la canción.
    if (!("mediaSession" in navigator) || station) return;
    if (!current) {
      navigator.mediaSession.metadata = null;
      return;
    }
    navigator.mediaSession.metadata = new MediaMetadata({
      title: current.meta.title,
      artist: current.meta.artist,
      album: current.meta.album,
      artwork: current.coverUrl
        ? [
            {
              src: current.coverUrl,
              sizes: "512x512",
              type: current.meta.cover?.type || "image/jpeg",
            },
          ]
        : [],
    });
  }, [current, station]);

  // Al volver a la app: el sonido se prepara antes de que toques reproducir.
  // En segundo plano Android suspende la salida de audio y el lector de la canción en pausa;
  // despertarlos aquí evita la espera al tocar el botón.
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState !== "visible") return;
      setCurrentTime(audio.currentTime);
      const ctx = pureRef.current ? null : ctxRef.current;
      if (ctx && ctx.state !== "running") {
        const t = performance.now();
        void ctx.resume().then(
          () => crumb(`audio despierto en ${Math.round(performance.now() - t)} ms`),
          () => undefined,
        );
      }
      if (audio.paused && audio.getAttribute("src") && Date.now() - pausedAtRef.current > 10_000 && audio.readyState < 3) {
        // Volver a pedir la posición actual recarga lo necesario sin que suene nada.
        try {
          audio.currentTime = audio.currentTime;
        } catch {
          // sin problema: se cargará al reproducir
        }
      }
    };
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    return () => {
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
    };
  }, [audio]);

  // ---- Cambiar de motor sin reiniciar: se calla uno, y el otro sigue en el mismo segundo.
  const handoffRef = useRef<{ from: HTMLAudioElement; id: string | null; url: string | null; at: number; play: boolean; broken: boolean } | null>(null);
  const switchPure = useCallback(
    async (on: boolean) => {
      const from = audioRef.current;
      if (pureRef.current === on || handoffRef.current) return;
      const was = !from.paused;
      const handoff = { from, id: null as string | null, url: null as string | null, at: 0, play: was, broken: false };
      handoffRef.current = handoff;
      setPureSwitching(true);
      crumb(`cambio de motor: ${on ? "bit-perfect" : "normal"}`);
      from.pause();
      stopTail();
      // El que se va suelta la salida antes de que entre el otro (con tope, por si no contesta).
      const leave = on ? (ctxRef.current?.suspend() ?? Promise.resolve()) : restDeck();
      await Promise.race([leave.catch(() => undefined), new Promise((r) => window.setTimeout(r, 600))]);
      // Se mira otra vez: mientras tanto se pudo elegir otra canción o encender la radio.
      handoff.play = (was || !from.paused) && !radio.getAttribute("src");
      from.pause();
      handoff.id = currentIdRef.current;
      handoff.url = objectUrlRef.current;
      handoff.at = cuedRef.current && !from.getAttribute("src") ? cueAtRef.current : from.currentTime || 0;
      handoff.broken = !!from.error;
      // Lo que estuviera a medias con el motor anterior (una transición, un reintento) ya no cuenta.
      loadSeqRef.current += 1;
      fadingRef.current = false;
      pureRef.current = on;
      audioRef.current = on ? pureDeck() : webAudio;
      rememberPure(on);
      setPureState(on);
    },
    [radio, stopTail, webAudio],
  );
  // Va después de los efectos que escuchan al reproductor: aquí ya están puestos en el nuevo.
  useEffect(() => {
    const h = handoffRef.current;
    if (!h || h.from === audio) return;
    handoffRef.current = null;
    setPureSwitching(false);
    h.from.removeAttribute("src");
    h.from.load();
    const g = mainGainRef.current;
    if (g && ctxRef.current) {
      // Si el cambio pilló una transición, el volumen pudo quedar a medias.
      g.gain.cancelScheduledValues(ctxRef.current.currentTime);
      g.gain.setValueAtTime(1, ctxRef.current.currentTime);
    }
    if (!h.id) return;
    cueAtRef.current = h.at;
    const cued = cuedRef.current === h.id;
    if (!h.url && cued) return; // aún se estaba preparando: se carga al dar play, donde iba
    if (!h.url || h.broken) {
      const id = h.id;
      if (h.at > 1) audio.addEventListener("loadedmetadata", () => currentIdRef.current === id && (audio.currentTime = h.at), { once: true });
      if (h.play || !cued) void playTrack(id);
      return;
    }
    if (h.play) ensureGraph();
    audio.src = h.url;
    audio.defaultPlaybackRate = rateRef.current;
    audio.playbackRate = rateRef.current;
    audio.currentTime = h.at;
    setCurrentTime(h.at);
    if (h.play) {
      setIsPlaying(true);
      audio.play().catch(() => setIsPlaying(!audio.paused));
    } else if (radio.getAttribute("src")) void restDeck();
  }, [audio, radio, ensureGraph, playTrack]);

  // Vigilante: a veces el motor web se queda «sonando» sin avanzar ni sonar y sin dar
  // ningún error (pasa con algunos AAC/M4A, o si Android suspende la salida de audio).
  // Si el tiempo no avanza: primero se despierta el audio; si sigue igual, se vuelve a
  // abrir la canción en el mismo punto; a la tercera, la decodifica el teléfono.
  useEffect(() => {
    let lastT = -1;
    let lastSrc = "";
    let stuckSince = 0;
    let woke = false;
    const rescues = new Map<string, number>();
    const mmss = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}`;
    const iv = window.setInterval(() => {
      const id = currentIdRef.current;
      const src = audio.getAttribute("src") ?? "";
      if (!id || !src || audio.paused || audio.ended || fadingRef.current) {
        lastT = -1;
        stuckSince = 0;
        return;
      }
      if (src !== lastSrc) {
        lastSrc = src;
        lastT = -1;
        stuckSince = 0;
      }
      const t = audio.currentTime;
      if (Math.abs(t - lastT) > 0.05) {
        lastT = t;
        stuckSince = 0;
        woke = false;
        return;
      }
      const now = performance.now();
      if (!stuckSince) {
        stuckSince = now;
        return;
      }
      const ms = now - stuckSince;
      const ctx = pureRef.current ? null : ctxRef.current;
      if (ctx && ctx.state !== "running" && !woke) {
        woke = true;
        crumb(`audio dormido (${ctx.state}) en ${mmss(t)}: despertando`);
        void ctx.resume().catch(() => undefined);
        return;
      }
      // Cargando datos: se le da más tiempo antes de intervenir.
      if (ms < (audio.readyState < 3 || audio.seeking ? 9000 : 3500)) return;
      stuckSince = now;
      const n = (rescues.get(id) ?? 0) + 1;
      rescues.set(id, n);
      crumb(`atorada en ${mmss(t)} (datos ${audio.readyState}, audio ${ctx?.state ?? "directo"}): rescate ${n}`);
      const track = tracksRef.current.find((x) => x.id === id);
      const seq = loadSeqRef.current;
      const resume = (url: string) => {
        if (seq !== loadSeqRef.current || currentIdRef.current !== id) return;
        objectUrlRef.current = url;
        if (audio.getAttribute("src") === url) audio.load();
        else audio.src = url;
        audio.addEventListener(
          "loadedmetadata",
          () => {
            try {
              audio.currentTime = t;
            } catch {
              // se queda al inicio
            }
          },
          { once: true },
        );
        void audio.play().catch(() => undefined);
      };
      if (n >= 3 && track && canNativeDecode() && !nativeTriedRef.current.has(id) && !src.includes("?c=")) {
        nativeTriedRef.current.add(id);
        rememberNative(track);
        forgetDecoded(track);
        crumb(`se atora seguido: que la decodifique el teléfono`);
        void nativePlayableUrl(track).then(resume, (e) => {
          crumb(`no se pudo decodificar ${track.meta.codec}: ${(e as Error)?.message ?? e}`);
          resume(src);
        });
        return;
      }
      resume(src);
    }, 1000);
    return () => window.clearInterval(iv);
  }, [audio]);

  useEffect(() => {
    if (!("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    // Con la radio encendida, los botones de la notificación son para la radio.
    const onRadio = () => !!radio.getAttribute("src");
    ms.setActionHandler("play", () => {
      if (!onRadio()) playFromSession();
      else if (radio.paused) toggleRadio();
    });
    ms.setActionHandler("pause", () => {
      if (!onRadio()) pauseFromSession();
      else if (!radio.paused) toggleRadio();
    });
    ms.setActionHandler("previoustrack", () => (onRadio() ? stepStation(-1) : previous()));
    ms.setActionHandler("nexttrack", () => (onRadio() ? stepStation(1) : next()));
    ms.setActionHandler("seekto", (d) => {
      if (d.seekTime != null && !onRadio()) seek(d.seekTime);
    });
    return () => {
      (
        ["play", "pause", "previoustrack", "nexttrack", "seekto"] as const
      ).forEach((a) => ms.setActionHandler(a, null));
    };
  }, [radio, playFromSession, pauseFromSession, previous, next, seek, toggleRadio, stepStation]);

  return {
    tracks,
    setAlbumCover,
    editTags,
    importBackup,
    queue,
    playOrder,
    playlists,
    activeList,
    favorites,
    toggleFavorite,
    ratings,
    setRating,
    activeListName,
    sortMode,
    setSortMode,
    playFrom,
    addExternalTracks,
    removeTracks,
    removeFromContext,
    upNext,
    playNextTrack,
    addToUpNext,
    removeFromUpNext,
    clearUpNext,
    station,
    radioState,
    savedStations,
    playStation,
    toggleRadio,
    stepStation,
    stopRadio,
    toggleSaveStation,
    crossfade,
    setCrossfade,
    stats: statsRef.current,
    statsTick,
    resetStats,
    current,
    isPlaying,
    /** Lo que ve el usuario: con recorte, la canción empieza en 0:00 y dura lo que dura sin lo que sobra. */
    currentTime: toView(trim, currentTime),
    duration: viewLength(trim, duration),
    trim,
    pure,
    pureSwitching,
    switchPure,
    fx,
    setFx,
    enhance,
    setEnhance,
    setComparing,
    recipe,
    applyTrims,
    positionFile,
    seekFile,
    volume,
    muted,
    shuffle,
    repeat,
    rate,
    eq,
    eqBands: EQ_BANDS,
    tone,
    loading,
    ready,
    /** En bit-perfect el sonido no pasa por la app: no hay nada que analizar. */
    analyser: pure ? null : analyser,
    lyricsSearching,
    sleepLeft,
    audioCtx: pure ? null : audioCtx,
    translating,
    translateLyrics,
    sleepAtTrackEnd,
    sleepActive: sleepEnd !== null || sleepAtTrackEnd,
    playTrack,
    togglePlay,
    next,
    previous,
    seek,
    setVolume,
    setMuted,
    setShuffle,
    cycleRepeat,
    setRate,
    setEqBand,
    applyEq,
    setTone,
    addFiles,
    removeTrack,
    clearLibrary,
    moveTrack,
    setActiveList,
    createPlaylist,
    renamePlaylist,
    deletePlaylist,
    toggleInPlaylist,
    searchLyrics,
    loadLrcFile,
    shiftLyrics,
    positionNow,
    setSleep,
  };
}

export type Player = ReturnType<typeof usePlayer>;
