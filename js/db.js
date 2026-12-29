// Dünne IndexedDB-Hülle. Alles bleibt auf diesem Gerät.
const STORES = { kv: 'k', cards: 'id', recordings: 'key', custom: 'id' };
let dbp;

export function open() {
  dbp ??= new Promise((res, rej) => {
    const r = indexedDB.open('tagalog', 1);
    r.onupgradeneeded = () => {
      for (const [s, keyPath] of Object.entries(STORES)) r.result.createObjectStore(s, { keyPath });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req?.result);
    t.onerror = t.onabort = () => rej(t.error);
  });
}

export const all = (store) => tx(store, 'readonly', (s) => s.getAll());
export const get = (store, key) => tx(store, 'readonly', (s) => s.get(key));
export const put = (store, val) => tx(store, 'readwrite', (s) => s.put(val));
export const del = (store, key) => tx(store, 'readwrite', (s) => s.delete(key));
export const clear = (store) => tx(store, 'readwrite', (s) => s.clear());
export const getKV = async (k, fallback) => (await get('kv', k))?.v ?? fallback;
export const setKV = (k, v) => put('kv', { k, v });
