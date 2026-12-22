// Geometría del planeta de la radio: puntos de tierra, fronteras y distancias.
import { BORDERS, COUNTRY_TABLE, LAND_ROWS } from "./worldMap";

const RAD = Math.PI / 180;

export interface CountryPos {
  lat: number;
  lon: number;
  /** Tamaño aproximado: radio en grados. */
  size: number;
}

/** Vector unitario de un lugar, escrito en `out` a partir de `i`. */
export function toVec(lat: number, lon: number, out: Float32Array, i: number) {
  const c = Math.cos(lat * RAD);
  out[i] = c * Math.cos(lon * RAD);
  out[i + 1] = c * Math.sin(lon * RAD);
  out[i + 2] = Math.sin(lat * RAD);
}

export interface World {
  countries: Map<string, CountryPos>;
  codes: string[];
  /** x, y, z de cada punto de tierra (un grado de separación). */
  dots: Float32Array;
  /** País de cada punto (índice en codes). */
  dotCc: Uint16Array;
  /** 1 si el punto también se dibuja en la cuadrícula gruesa (planeta entero). */
  coarse: Uint8Array;
  lines: Float32Array[];
}

let world: World | null = null;

export function getWorld(): World {
  if (world) return world;
  const countries = new Map<string, CountryPos>();
  for (const row of COUNTRY_TABLE.split(";")) {
    const [lat, lon, size] = row.slice(2).split(",").map(Number);
    countries.set(row.slice(0, 2), { lat, lon, size });
  }
  const codes: string[] = [];
  const index = new Map<string, number>();
  const xyz: number[] = [];
  const cc: number[] = [];
  const coarse: number[] = [];
  const v = new Float32Array(3);
  LAND_ROWS.split(";").forEach((row, r) => {
    const lat = 83.5 - r;
    const n = Math.round(360 * Math.cos(lat * RAD));
    let i = 0;
    for (const m of row.matchAll(/(_|[A-Z-]{2})(\d+)/g)) {
      const run = Number(m[2]);
      if (m[1] !== "_") {
        let k = index.get(m[1]);
        if (k === undefined) {
          k = codes.push(m[1]) - 1;
          index.set(m[1], k);
        }
        for (let j = i; j < i + run; j++) {
          toVec(lat, -180 + ((j + 0.5) * 360) / n, v, 0);
          xyz.push(v[0], v[1], v[2]);
          cc.push(k);
          coarse.push(r % 2 === 0 && j % 2 === 0 ? 1 : 0);
        }
      }
      i += run;
    }
  });
  const lines = BORDERS.split(";").map((l) => {
    const d = l.split(" ").map(Number);
    const out = new Float32Array((d.length / 2) * 3);
    let x = 0;
    let y = 0;
    for (let i = 0; i < d.length / 2; i++) {
      x += d[i * 2];
      y += d[i * 2 + 1];
      toVec(y / 10, x / 10, out, i * 3);
    }
    return out;
  });
  world = {
    countries,
    codes,
    dots: Float32Array.from(xyz),
    dotCc: Uint16Array.from(cc),
    coarse: Uint8Array.from(coarse),
    lines,
  };
  return world;
}

/** País en un lugar del mapa, o null si es mar. */
export function countryAt(lat: number, lon: number): string | null {
  const w = getWorld();
  const p = new Float32Array(3);
  toVec(lat, lon, p, 0);
  let best = Math.cos(1.1 * RAD);
  let cc: string | null = null;
  for (let i = 0; i < w.dotCc.length; i++) {
    const d = w.dots[i * 3] * p[0] + w.dots[i * 3 + 1] * p[1] + w.dots[i * 3 + 2] * p[2];
    if (d > best) {
      best = d;
      cc = w.codes[w.dotCc[i]];
    }
  }
  return cc === "--" ? null : cc;
}

/** Acercamiento con el que un país llena el planeta. */
export const zoomFor = (size: number) => Math.min(9, Math.max(1.3, 26 / Math.max(size, 1.6)));

/** Los `n` lugares más cercanos a (lat, lon), del más cercano al más lejano. */
export function nearest<T extends { lat?: number; lon?: number }>(list: T[], lat: number, lon: number, n: number): T[] {
  const p = new Float32Array(3);
  const q = new Float32Array(3);
  toVec(lat, lon, p, 0);
  return list
    .filter((s) => s.lat !== undefined && s.lon !== undefined)
    .map((s) => {
      toVec(s.lat!, s.lon!, q, 0);
      return { s, d: q[0] * p[0] + q[1] * p[1] + q[2] * p[2] };
    })
    .sort((a, b) => b.d - a.d)
    .slice(0, n)
    .map((x) => x.s);
}
