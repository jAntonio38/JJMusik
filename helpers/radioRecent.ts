import type { Station } from "./usePlayer";

const KEY = "jjmusik-radio-recientes";
const MAX = 15;

/** Últimas emisoras escuchadas (solo en el teléfono). */
export function readRecent(): Station[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(v) ? (v as Station[]).filter((s) => s?.id && s.url && s.name) : [];
  } catch {
    return [];
  }
}

/** Suma las de una copia de seguridad detrás de las que ya hay. */
export function mergeRecent(list: Station[]) {
  const mine = readRecent();
  const ids = new Set(mine.map((s) => s.id));
  try {
    localStorage.setItem(KEY, JSON.stringify([...mine, ...list.filter((s) => !ids.has(s.id))].slice(0, MAX)));
  } catch {
    // no se guardará
  }
}

export function addRecent(st: Station): Station[] {
  const list = [st, ...readRecent().filter((s) => s.id !== st.id)].slice(0, MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // no se guardará
  }
  return list;
}
