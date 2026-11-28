'use strict';
/* Bază de date locală (IndexedDB) – cărțile rămân pe dispozitiv.
   books = detalii (titlu, autor, progres), texts = conținutul, fonts = fonturi proprii,
   files = fișierul original (ca să putem reprocesa cartea după actualizări) */
const DB = (() => {
  let dbp = null;
  function open() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const r = indexedDB.open('cititor', 3);
      r.onupgradeneeded = () => {
        const d = r.result;
        ['books', 'texts', 'fonts', 'files', 'kv', 'friends'].forEach(s => {
          if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
        });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => res(req ? req.result : undefined);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  }
  return {
    get: (s, k) => tx(s, 'readonly', st => st.get(k)),
    put: (s, v) => tx(s, 'readwrite', st => st.put(v)),
    del: (s, k) => tx(s, 'readwrite', st => st.delete(k)),
    all: s => tx(s, 'readonly', st => st.getAll()),
  };
})();
try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* opțional */ }
