// Qué novedades enseñar tras actualizar. Aparte de la pantalla, para poder probarlo.
export interface Notes {
  version: string;
  date?: string;
  notes: string[];
}

/**
 * `seen`: última versión que se abrió (null si nunca se apuntó). `fresh`: instalación nueva.
 * Devuelve las versiones que no se han visto, la más nueva primero; vacío si no hay nada que contar.
 */
export function unseenNotes(all: Notes[], mine: string, seen: string | null, fresh: boolean): Notes[] {
  const now = Number(mine);
  if (!(now > 0) || fresh || seen === mine) return [];
  const before = Number(seen);
  // Volver a una versión anterior no es una novedad.
  if (before > now) return [];
  // Las de prueba (32.97) enseñan ya las notas de la versión que preparan (33).
  const list = all.filter((r) => Number(r.version) <= Math.ceil(now) && Number(r.version) > (before > 0 ? before : Math.ceil(now) - 1));
  return list.slice(0, 3);
}

/** «Sonido envolvente: con…» → título y explicación. */
export function splitNote(n: string): [string, string] {
  const i = n.indexOf(": ");
  if (i > 0 && i < 46) return [n.slice(0, i), n.slice(i + 2, i + 3).toUpperCase() + n.slice(i + 3)];
  return ["", n];
}
