// Tiny IndexedDB wrapper. Stores: cards (keyPath id), meta (key/value), log (append-only review log).
const NAME = 'nomen';
const VERSION = 1;
let dbPromise;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('cards')) db.createObjectStore('cards', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('log')) db.createObjectStore('log', { autoIncrement: true });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function run(stores, mode, fn) {
  return open().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(stores, mode);
        let result;
        const req = fn(tx);
        if (req && 'onsuccess' in req) req.onsuccess = () => (result = req.result);
        tx.oncomplete = () => resolve(result);
        tx.onerror = tx.onabort = () => reject(tx.error);
      })
  );
}

export const getAll = (store) => run(store, 'readonly', (tx) => tx.objectStore(store).getAll());
export const getMeta = (key) => run('meta', 'readonly', (tx) => tx.objectStore('meta').get(key));
export const setMeta = (key, value) => run('meta', 'readwrite', (tx) => void tx.objectStore('meta').put(value, key));

export const putCards = (cards) =>
  run('cards', 'readwrite', (tx) => {
    const s = tx.objectStore('cards');
    for (const c of cards) s.put(c);
  });

export const addLog = (entry) => run('log', 'readwrite', (tx) => void tx.objectStore('log').add(entry));

/** Replace everything (used by import and reset). meta is a plain {key: value} object. */
export const replaceAll = ({ cards = [], meta = {}, log = [] }) =>
  run(['cards', 'meta', 'log'], 'readwrite', (tx) => {
    const c = tx.objectStore('cards');
    const m = tx.objectStore('meta');
    const l = tx.objectStore('log');
    c.clear();
    m.clear();
    l.clear();
    for (const card of cards) c.put(card);
    for (const [k, v] of Object.entries(meta)) m.put(v, k);
    for (const e of log) l.add(e);
  });
