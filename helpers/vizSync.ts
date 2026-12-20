// Sincronía de los visualizadores con lo que de verdad se oye.

/** Analizador extra que solo escucha los graves (filtro de 150 Hz) de cada analizador principal. */
export const bassTaps = new WeakMap<AnalyserNode, AnalyserNode>();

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
  const v = Math.max(-300, Math.min(600, Math.round(ms)));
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
