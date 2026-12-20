import type { TrackMeta } from "./readTrackMeta";

export interface StoredTrack {
  id: string;
  order: number;
  file: File;
  meta: TrackMeta;
  /** Canción de una carpeta del teléfono: se reproduce desde aquí y `file` va vacío. */
  src?: string;
}

const DB_NAME = "reproductor-musica";
const STORE = "tracks";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  work: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  const db = await openDb();
  return new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = work(tx.objectStore(STORE));
    tx.oncomplete = () => {
      db.close();
      resolve(req ? req.result : undefined);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}

/** Persists the queue (files included) in the browser's IndexedDB. Every call can fail: callers catch. */
export const trackStore = {
  async loadAll(): Promise<StoredTrack[]> {
    const rows = await run<StoredTrack[]>("readonly", (s) => s.getAll());
    return (rows ?? []).sort((a, b) => a.order - b.order);
  },
  async put(track: StoredTrack): Promise<void> {
    await run("readwrite", (s) => {
      s.put(track);
    });
  },
  async remove(id: string): Promise<void> {
    await run("readwrite", (s) => {
      s.delete(id);
    });
  },
  async updateMeta(id: string, meta: TrackMeta): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      const getReq = store.get(id);
      getReq.onsuccess = () => {
        if (getReq.result) store.put({ ...getReq.result, meta });
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  },
  async saveOrder(ids: string[]): Promise<void> {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      const store = tx.objectStore(STORE);
      ids.forEach((id, order) => {
        const getReq = store.get(id);
        getReq.onsuccess = () => {
          if (getReq.result) store.put({ ...getReq.result, order });
        };
      });
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  },
  async clear(): Promise<void> {
    await run("readwrite", (s) => {
      s.clear();
    });
  },
};