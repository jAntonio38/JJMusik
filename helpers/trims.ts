// Partes que JJMusik se salta al reproducir (intros habladas, silencios…). El archivo no se toca:
// solo se guarda desde dónde y hasta dónde suena, y se puede quitar cuando sea.
import { useSyncExternalStore } from "react";

export interface Trim {
  /** Segundo del archivo donde empieza. */
  from: number;
  /** Segundo donde termina (sin él, hasta el final). */
  to?: number;
  /** Tramos de en medio que se saltan, en orden. */
  skip?: [number, number][];
  /** Ajuste (ms) que tenía la letra de internet antes del recorte, para devolverlo al quitarlo. */
  shift?: number;
}

export const TRIMS_KEY = "jjmusik-recortes";

const num = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && x >= 0;

/** Ordena y limpia; null si no recorta nada. */
export function cleanTrim(t: unknown): Trim | null {
  if (!t || typeof t !== "object") return null;
  const v = t as Record<string, unknown>;
  const from = num(v.from) ? v.from : 0;
  const to = num(v.to) && v.to > from + 5 ? v.to : undefined;
  const list = (Array.isArray(v.skip) ? v.skip : [])
    .filter((x): x is [number, number] => Array.isArray(x) && num(x[0]) && num(x[1]) && x[1] - x[0] > 0.2)
    .map(([a, b]): [number, number] => [Math.max(a, from), to === undefined ? b : Math.min(b, to)])
    .filter(([a, b]) => b - a > 0.2)
    .sort((a, b) => a[0] - b[0]);
  const skip: [number, number][] = [];
  for (const s of list) {
    const last = skip[skip.length - 1];
    if (last && s[0] <= last[1]) last[1] = Math.max(last[1], s[1]);
    else skip.push(s);
  }
  if (from < 0.05 && to === undefined && !skip.length) return null;
  return { from, ...(to === undefined ? {} : { to }), ...(skip.length ? { skip } : {}), ...(num(v.shift) && v.shift > 0 ? { shift: v.shift } : {}) };
}

// ---- Del segundo del archivo al que ve el usuario, y al revés
/** Con el recorte, la canción «empieza» en 0:00. */
export function toView(t: Trim | null | undefined, file: number): number {
  if (!t) return file;
  let v = Math.min(file, t.to ?? Infinity) - t.from;
  for (const [a, b] of t.skip ?? []) if (file > a) v -= Math.min(file, b) - a;
  return Math.max(0, v);
}
export function toFile(t: Trim | null | undefined, view: number): number {
  if (!t) return view;
  let f = view + t.from;
  for (const [a, b] of t.skip ?? []) if (f >= a) f += b - a;
  return t.to === undefined ? f : Math.min(f, t.to);
}
export const viewLength = (t: Trim | null | undefined, duration: number) => (t && duration > 0 ? toView(t, duration) : duration);

/** Qué hacer en este instante: saltar a otro segundo, terminar o seguir (y cuánto falta para el siguiente corte). */
export function stepOf(t: Trim, file: number): { jump: number } | { end: true } | { next: number } {
  if (file < t.from - 0.06) return { jump: t.from };
  if (t.to !== undefined && file >= t.to - 0.02) return { end: true };
  for (const [a, b] of t.skip ?? []) {
    // Si lo que se salta llega hasta el final, termina.
    if (file >= a - 0.02 && file < b - 0.02) return t.to !== undefined && b >= t.to - 0.05 ? { end: true } : { jump: b };
  }
  const ahead = [...(t.skip ?? []).map((s) => s[0]), ...(t.to === undefined ? [] : [t.to])].filter((x) => x > file);
  return { next: ahead.length ? Math.min(...ahead) - file : Infinity };
}

// ---- Guardado
let store: Record<string, Trim> = {};
try {
  const raw: unknown = JSON.parse(localStorage.getItem(TRIMS_KEY) ?? "{}");
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    for (const [id, t] of Object.entries(raw)) {
      const c = cleanTrim(t);
      if (c) store[id] = c;
    }
  }
} catch {
  // Sin almacenamiento o dañado: sin recortes.
}
const listeners = new Set<() => void>();

export const trimOf = (id: string | null | undefined): Trim | null => (id ? (store[id] ?? null) : null);
export const allTrims = () => store;

/** `null` quita el recorte. Devuelve false si no se pudo guardar. */
export function setTrims(changes: [string, Trim | null][]): boolean {
  const next = { ...store };
  for (const [id, t] of changes) {
    const c = cleanTrim(t);
    if (c) next[id] = c;
    else delete next[id];
  }
  store = next;
  for (const f of listeners) f();
  try {
    localStorage.setItem(TRIMS_KEY, JSON.stringify(store));
    return true;
  } catch {
    return false;
  }
}

export const useTrims = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => listeners.delete(f);
    },
    allTrims,
    allTrims,
  );

/** Recorte de lo que suena en cada elemento de audio: lo usan la notificación y el widget. */
export const mediaTrims = new WeakMap<HTMLMediaElement, () => Trim | null>();
