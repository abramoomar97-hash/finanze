// Archivio locale (IndexedDB). Tutto resta su questo dispositivo.
export const STORES = ['tx', 'accounts', 'categories', 'tags', 'recurring', 'dues', 'photos', 'meta'];
let db;
export function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('conti-miei', 2);
    r.onupgradeneeded = () => STORES.forEach(s => r.result.objectStoreNames.contains(s) || r.result.createObjectStore(s, { keyPath: 'id' }));
    r.onsuccess = () => { db = r.result; res(); };
    r.onerror = () => rej(r.error);
  });
}
const one = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
export const all = s => one(db.transaction(s).objectStore(s).getAll());
export const get = (s, id) => one(db.transaction(s).objectStore(s).get(id));
// ops: ['put', store, oggetto] | ['del', store, id] | ['clear', store]. O riescono tutte o nessuna.
export function write(ops) {
  return new Promise((res, rej) => {
    if (!ops.length) return res();
    const t = db.transaction([...new Set(ops.map(o => o[1]))], 'readwrite');
    t.oncomplete = () => res();
    t.onerror = t.onabort = () => rej(t.error);
    for (const [k, s, v] of ops) {
      const st = t.objectStore(s);
      k === 'put' ? st.put(v) : k === 'del' ? st.delete(v) : st.clear();
    }
  });
}
