// Sincronía de los visualizadores con lo que de verdad se oye.

/** Analizador extra que solo escucha los graves (filtro de 150 Hz) de cada analizador principal. */
export const bassTaps = new WeakMap<AnalyserNode, AnalyserNode>();
/** Segundos de más que tarda el sonido en llegar al analizador (al cambiar el tono). */
export const fxDelays = new WeakMap<AnalyserNode, () => number>();

const KEY = "jjmusik-viz-sync";
type Store = { bt: number; other: number };

const read = (): Store => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { bt: Number(v.bt) || 0, other: Number(v.other) || 0 };
  } catch {
    return { bt: 0, other: 0 };
  }
};

let store = read();

/** Ajuste manual (ms) que el usuario hizo para esta salida: + retrasa las figuras. */
export const getVizOffset = (bluetooth: boolean) => (bluetooth ? store.bt : store.other);

export const setVizOffset = (bluetooth: boolean, ms: number) => {
  const v = Math.max(-500, Math.min(900, Math.round(ms)));
  store = { ...store, [bluetooth ? "bt" : "other"]: v };
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // Sin almacenamiento: el ajuste dura hasta cerrar la app.
  }
  return v;
};

/**
 * Retraso extra por Bluetooth cuando el navegador no lo cuenta en outputLatency:
 * los auriculares inalámbricos suelen sumar 150–250 ms.
 */
export const bluetoothExtra = (reportedMs: number) => Math.max(0, 200 - reportedMs);

/** Retraso que se calcula solo (lo que dice el navegador + el extra por Bluetooth), en ms. */
export const autoLatencyMs = (ctx: BaseAudioContext | null | undefined, bluetooth: boolean) => {
  const ac = ctx as (AudioContext & { outputLatency?: number }) | null | undefined;
  const reported = Math.max(0, ((ac?.outputLatency ?? 0) + (ac?.baseLatency ?? 0)) * 1000);
  return reported + (bluetooth ? bluetoothExtra(reported) : 0);
};

/** Máximo retraso total que el visualizador sabe compensar. */
export const MAX_LATENCY_MS = 1400;
