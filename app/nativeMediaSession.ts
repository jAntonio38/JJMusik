// En la app de Android, conecta la "Media Session" del navegador con la nativa.
//
// El reproductor (código compartido con Floot) usa la API estándar
// navigator.mediaSession para el título, la carátula y los botones.
// Dentro de la app de Android eso no basta: hace falta un servicio en primer
// plano para que el sistema no corte la música con la pantalla apagada y para
// que salgan los controles en la notificación y la pantalla de bloqueo.
// Este puente sustituye navigator.mediaSession por uno que habla con el plugin
// nativo, así el código del reproductor no cambia.
import { Capacitor } from "@capacitor/core";
import {
  MediaSession as NativeMediaSession,
  type MediaSessionAction as NativeAction,
} from "@capgo/capacitor-media-session";
import { crumb, nativeMediaAllowed } from "./diagnostics";
import { deckHooks, quietMedia } from "./pureDeck";
import { mediaTrims, toView, viewLength } from "../helpers/trims";
import { installWidget, widgetPlaying, widgetPosition, widgetSong } from "./widget";

const SUPPORTED: readonly NativeAction[] = [
  "play",
  "pause",
  "seekbackward",
  "seekforward",
  "previoustrack",
  "nexttrack",
  "seekto",
  "stop",
];

const ignore = () => undefined;

/** Las carátulas son blob: URLs que el lado nativo no puede leer: las pasamos a data: URL. */
async function toDataUrl(src: string, max = 512): Promise<string | null> {
  if (src.startsWith("data:") || src.startsWith("http")) return src;
  try {
    const blob = await (await fetch(src)).blob();
    const bmp = await createImageBitmap(blob);
    const size = Math.min(max, Math.max(bmp.width, bmp.height));
    const scale = size / Math.max(bmp.width, bmp.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    bmp.close();
    return canvas.toDataURL("image/jpeg", 0.85);
  } catch {
    return null;
  }
}

/**
 * El WebView de Android no trae MediaMetadata (sí lo trae Chrome). Como este
 * puente crea navigator.mediaSession, el reproductor intenta "new MediaMetadata"
 * y sin esto fallaba al empezar cada canción (pantalla negra).
 */
function ensureMediaMetadata() {
  if (typeof window.MediaMetadata === "function") return;
  class MediaMetadataPolyfill {
    title: string;
    artist: string;
    album: string;
    artwork: ReadonlyArray<MediaImage>;
    constructor(init: MediaMetadataInit = {}) {
      this.title = init.title ?? "";
      this.artist = init.artist ?? "";
      this.album = init.album ?? "";
      this.artwork = [...(init.artwork ?? [])];
    }
  }
  (window as unknown as { MediaMetadata: unknown }).MediaMetadata = MediaMetadataPolyfill;
}

export function installNativeMediaSession() {
  ensureMediaMetadata();
  if (!Capacitor.isNativePlatform() || !nativeMediaAllowed()) return;

  // Los mismos botones sirven para la notificación y para el widget.
  const handlers = new Map<string, (d: { action: MediaSessionAction }) => void>();
  installWidget(handlers);

  let metadata: MediaMetadata | null = null;
  let playbackState: MediaSessionPlaybackState = "none";
  let seq = 0;

  const sendMetadata = async (m: MediaMetadata | null) => {
    if (!nativeMediaAllowed()) return;
    const mine = ++seq;
    if (!m) {
      await NativeMediaSession.setMetadata({ title: "", artist: "", album: "", artwork: [] }).catch(ignore);
      return;
    }
    const base = { title: m.title, artist: m.artist, album: m.album };
    // Primero el texto, para que la notificación se actualice al instante.
    await NativeMediaSession.setMetadata({ ...base, artwork: [] }).catch(ignore);
    const art = [...m.artwork].sort((a, b) => parseInt(b.sizes ?? "0") - parseInt(a.sizes ?? "0"))[0];
    if (!art) return;
    const src = await toDataUrl(art.src);
    if (!src || mine !== seq) return;
    crumb(`nativo: carátula ${Math.round(src.length / 1024)} KB`);
    await NativeMediaSession.setMetadata({ ...base, artwork: [{ src, sizes: "512x512", type: "image/jpeg" }] }).catch(ignore);
  };

  const bridge = {
    get metadata() {
      return metadata;
    },
    set metadata(m: MediaMetadata | null) {
      metadata = m;
      void sendMetadata(m);
      void widgetSong(m, async () => (m?.artwork[0] ? toDataUrl(m.artwork[0].src, 320) : null));
    },
    get playbackState() {
      return playbackState;
    },
    set playbackState(s: MediaSessionPlaybackState) {
      if (s !== playbackState) widgetPlaying(s === "playing");
      if (s === playbackState || !nativeMediaAllowed()) {
        playbackState = s;
        return;
      }
      playbackState = s;
      crumb(`nativo: estado ${s}`);
      NativeMediaSession.setPlaybackState({ playbackState: s })
        .then(() => crumb(`nativo: estado ${s} aceptado`))
        .catch((e) => crumb(`nativo: estado rechazado ${String(e).slice(0, 80)}`));
    },
    setActionHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
      if (!SUPPORTED.includes(action as NativeAction)) return;
      if (handler) handlers.set(action, handler);
      else handlers.delete(action);
      NativeMediaSession.setActionHandler(
        { action: action as NativeAction },
        handler
          ? (d) => handler({ action, seekTime: d.seekTime ?? undefined } as MediaSessionActionDetails)
          : null,
      ).catch(ignore);
    },
    setPositionState(state?: MediaPositionState) {
      if (!state?.duration || !Number.isFinite(state.duration)) return;
      widgetPosition(Math.min(state.position ?? 0, state.duration), state.duration, state.playbackRate ?? 1);
      if (!nativeMediaAllowed()) return;
      NativeMediaSession.setPositionState({
        duration: state.duration,
        position: Math.min(state.position ?? 0, state.duration),
        playbackRate: state.playbackRate ?? 1,
      }).catch(ignore);
    },
    setCameraActive: ignore,
    setMicrophoneActive: ignore,
  };

  Object.defineProperty(navigator, "mediaSession", { value: bridge, configurable: true });
  followMediaElements(bridge);
}

/**
 * El reproductor no informa de si suena o está en pausa ni de la posición.
 * El servicio nativo lo necesita (sin "playing"/"paused" no arranca), así que
 * lo sacamos de los propios elementos de audio: cada vez que uno empieza a
 * sonar le ponemos escuchas. Manda el último que emitió "playing" (la cola
 * de un fundido o la radio dejan de mandar en cuanto otro empieza).
 */
function followMediaElements(session: {
  playbackState: MediaSessionPlaybackState;
  setPositionState(state?: MediaPositionState): void;
}) {
  const watched = new WeakSet<HTMLMediaElement>();
  let current: HTMLMediaElement | null = null;
  let lastPos = 0;

  const sendPosition = (el: HTMLMediaElement, force = false) => {
    const now = Date.now();
    if (!force && now - lastPos < 5000) return;
    lastPos = now;
    const trim = mediaTrims.get(el)?.() ?? null;
    session.setPositionState({
      duration: viewLength(trim, el.duration),
      position: toView(trim, el.currentTime),
      playbackRate: el.playbackRate || 1,
    });
  };

  const watch = (el: HTMLMediaElement) => {
    if (watched.has(el)) return;
    watched.add(el);
    el.addEventListener("playing", () => {
      current = el;
      session.playbackState = "playing";
      sendPosition(el, true);
    });
    const stopped = () => {
      if (el !== current) return;
      session.playbackState = "paused";
      sendPosition(el, true);
    };
    el.addEventListener("pause", stopped);
    el.addEventListener("ended", stopped);
    el.addEventListener("seeked", () => el === current && sendPosition(el, true));
    el.addEventListener("ratechange", () => el === current && sendPosition(el, true));
    el.addEventListener("timeupdate", () => el === current && sendPosition(el));
  };

  const play = HTMLMediaElement.prototype.play;
  deckHooks.watch = watch;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    if (!quietMedia.has(this)) watch(this);
    return play.call(this);
  };
}
