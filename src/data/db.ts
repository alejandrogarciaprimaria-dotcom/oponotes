// Acceso a IndexedDB (la base de datos interna del navegador).
// DB_VERSION cambia solo si se añaden "almacenes" o índices nuevos;
// los cambios en la forma de los registros van en migrations.ts.

export const DB_NAME = 'oponotes';
export const DB_VERSION = 3;

export type StoreName = 'notebooks' | 'pages' | 'settings' | 'folders' | 'assets' | 'recordings';

// Cambios estructurales por versión de base de datos. No borrar los antiguos.
const upgrades: Record<number, (db: IDBDatabase, tx: IDBTransaction) => void> = {
  1: (db) => {
    db.createObjectStore('notebooks', { keyPath: 'id' });
    const pages = db.createObjectStore('pages', { keyPath: 'id' });
    pages.createIndex('notebookId', 'notebookId');
    db.createObjectStore('settings', { keyPath: 'key' });
  },
  2: (db) => {
    db.createObjectStore('folders', { keyPath: 'id' });
  },
  3: (db) => {
    db.createObjectStore('assets', { keyPath: 'id' });
    const rec = db.createObjectStore('recordings', { keyPath: 'id' });
    rec.createIndex('notebookId', 'notebookId');
  },
};

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (ev) => {
      const db = req.result;
      const tx = req.transaction!;
      for (let v = ev.oldVersion + 1; v <= DB_VERSION; v++) upgrades[v]?.(db, tx);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Cierra otras pestañas de Oponotes y vuelve a abrirla.'));
  });
  return dbPromise;
}

/** Solo para tests: olvida la conexión abierta. */
export function _resetDbForTests() {
  dbPromise = null;
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transacción cancelada'));
  });
}

export async function get<T>(store: StoreName, key: string): Promise<T | undefined> {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).get(key));
}

export async function getAll<T>(store: StoreName): Promise<T[]> {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).getAll());
}

export async function getAllKeys(store: StoreName): Promise<string[]> {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).getAllKeys()) as Promise<string[]>;
}

export async function getAllByIndex<T>(store: StoreName, index: string, value: string): Promise<T[]> {
  const db = await openDb();
  return wrap(db.transaction(store).objectStore(store).index(index).getAll(value));
}

/** Escribe y borra en varios almacenes de una sola vez (todo o nada). */
export async function write(
  ops: { put?: [StoreName, unknown][]; del?: [StoreName, string][] },
): Promise<void> {
  const db = await openDb();
  const stores = new Set<StoreName>();
  ops.put?.forEach(([s]) => stores.add(s));
  ops.del?.forEach(([s]) => stores.add(s));
  if (!stores.size) return;
  const tx = db.transaction([...stores], 'readwrite');
  ops.put?.forEach(([s, v]) => tx.objectStore(s).put(v));
  ops.del?.forEach(([s, k]) => tx.objectStore(s).delete(k));
  await done(tx);
}

export async function clearAll(): Promise<void> {
  const db = await openDb();
  const all: StoreName[] = ['notebooks', 'pages', 'settings', 'folders', 'assets', 'recordings'];
  const tx = db.transaction(all, 'readwrite');
  tx.objectStore('assets').clear();
  tx.objectStore('recordings').clear();
  tx.objectStore('folders').clear();
  tx.objectStore('notebooks').clear();
  tx.objectStore('pages').clear();
  tx.objectStore('settings').clear();
  await done(tx);
}
