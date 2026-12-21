// Guarda en el teléfono las listas de emisoras para no gastar datos en cada visita.
const DB = "jjmusik-radio";
const STORE = "listas";

interface Entry<T> {
  t: number;
  v: T;
}

const memory = new Map<string, Promise<unknown>>();

function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
}

async function read<T>(key: string): Promise<Entry<T> | undefined> {
  try {
    const db = await open();
    return await new Promise((ok, no) => {
      const r = db.transaction(STORE).objectStore(STORE).get(key);
      r.onsuccess = () => ok(r.result as Entry<T> | undefined);
      r.onerror = () => no(r.error);
      r.transaction!.oncomplete = () => db.close();
    });
  } catch {
    return undefined;
  }
}

async function write<T>(key: string, v: T) {
  try {
    const db = await open();
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put({ t: Date.now(), v } satisfies Entry<T>, key);
    tx.oncomplete = () => db.close();
  } catch {
    // Sin caché: se volverá a pedir la próxima vez.
  }
}

/** Lo guardado si es reciente; si no, lo pide. Sin conexión vale también lo viejo. */
export function cached<T extends unknown[]>(key: string, maxAge: number, load: () => Promise<T>): Promise<T> {
  const mem = memory.get(key) as Promise<T> | undefined;
  if (mem) return mem;
  const p = (async () => {
    const old = await read<T>(key);
    if (old && Date.now() - old.t < maxAge) return old.v;
    try {
      const v = await load();
      if (v.length) void write(key, v);
      return v;
    } catch (e) {
      if (old) return old.v;
      throw e;
    }
  })();
  memory.set(key, p);
  // Si falló, que se pueda reintentar.
  p.catch(() => memory.delete(key));
  return p;
}
