// A qué altura de la canción va lo que de verdad se está oyendo, para que la letra no se adelante.
import { useEffect, useRef, useState } from "react";
import { useBluetoothOut } from "../app/audioOut";
import { heardTime, lyricIndex, type Lyrics } from "./parseLrc";
import { autoLatencyMs, fxDelays, getVizOffset } from "./vizSync";

interface Source {
  /** Segundo exacto del reproductor (el que se está preparando, no el que se oye). */
  positionNow: () => number;
  /** El segundo del archivo, sin recortes: con él van las letras que trae el propio archivo. */
  positionFile: () => number;
  analyser: AnalyserNode | null;
  rate: number;
  /** En pausa no hay sonido en camino: lo que se ve es donde quedó. */
  isPlaying: boolean;
}

/**
 * Función que da el segundo que se oye ahora. Usa el mismo retraso que los visualizadores
 * (el que calcula el teléfono más lo que el usuario haya calibrado).
 */
export function useHeardTime({ positionNow, positionFile, analyser, rate, isPlaying }: Source, lyrics: Lyrics | undefined) {
  const bluetooth = useBluetoothOut(!!lyrics?.lines);
  // Las de internet son de la canción original: van con lo que se ve, ya sin la intro.
  const position = lyrics?.source === "lrclib" ? positionNow : positionFile;
  const latest = useRef({ position, analyser, rate, isPlaying, bluetooth, shift: 0 });
  latest.current = { position, analyser, rate, isPlaying, bluetooth, shift: lyrics?.shift ?? 0 };
  const delay = useRef({ ms: 0, at: -1e9 });
  const [now] = useState(() => () => {
    const c = latest.current;
    const t = performance.now();
    // Sin Web Audio el propio navegador ya descuenta el retraso.
    if (t - delay.current.at > 1000) {
      const ms = c.analyser ? Math.max(0, autoLatencyMs(c.analyser.context, c.bluetooth) + getVizOffset(c.bluetooth)) + (fxDelays.get(c.analyser)?.() ?? 0) * 1000 : 0;
      delay.current = { ms, at: t };
    }
    return heardTime(c.position(), c.isPlaying ? delay.current.ms : 0, c.rate, c.shift);
  });
  return now;
}

/** Texto de la línea que se oye ahora (para los diseños que muestran una sola). */
export function useLyricLine(src: Source, lyrics: Lyrics | undefined, playing: boolean, currentTime: number): string | null {
  const heard = useHeardTime(src, lyrics);
  const lines = lyrics?.lines;
  const [index, setIndex] = useState(-1);
  useEffect(() => {
    if (!lines) return;
    const tick = () => setIndex(lyricIndex(lines, heard()));
    tick();
    if (!playing) return;
    const id = window.setInterval(tick, 100);
    return () => window.clearInterval(id);
    // En pausa, currentTime avisa cuando se mueve la barra.
  }, [lines, playing, heard, playing ? 0 : currentTime]);
  if (!lines) return null;
  for (let i = Math.min(index, lines.length - 1); i >= 0; i--) if (lines[i].text) return lines[i].text;
  return lines.find((l) => l.text)?.text ?? null;
}
