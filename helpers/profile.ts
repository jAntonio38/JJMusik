import { useSyncExternalStore } from "react";

/** Perfil local: solo vive en este teléfono (localStorage), nunca se envía a ningún servidor. */
export interface Profile {
  name: string;
  /** Cuándo se registró (ms). */
  since: number;
}

const KEY = "jjmusik-perfil";
export const NAME_MAX = 30;

const listeners = new Set<() => void>();
let cache: Profile | null | undefined;

function read(): Profile | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (raw && typeof raw.name === "string" && raw.name.trim()) {
      return { name: raw.name.trim().slice(0, NAME_MAX), since: Number(raw.since) || Date.now() };
    }
  } catch {
    // Perfil dañado: se vuelve a pedir el nombre.
  }
  return null;
}

export function getProfile(): Profile | null {
  if (cache === undefined) cache = read();
  return cache;
}

export function saveProfileName(name: string) {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, NAME_MAX);
  if (!clean) return;
  const next: Profile = { name: clean, since: getProfile()?.since ?? Date.now() };
  cache = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Sin espacio: el nombre dura hasta cerrar la app.
  }
  listeners.forEach((l) => l());
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

export function useProfile(): Profile | null {
  return useSyncExternalStore(subscribe, getProfile, () => null);
}
