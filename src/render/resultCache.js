// ---------- Saved results of slow calculations ----------
// Keeps per-hand results (e.g. play-quality mistakes) in IndexedDB, the browser's built-in
// database, so they're worked out once rather than on every visit. A separate database from the
// saved hands, so clearing or changing it never touches them. Each entry is { id, v, value }:
// `v` is a version label, and entries with a different label are ignored (and later overwritten).
// Without IndexedDB (some private-browsing modes) nothing is saved and everything still works.

const DB_NAME = 'pokerHandReviewCache';

function openDb(store) {
  return new Promise(resolve => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(store, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

export function createResultCache(store) {
  const dbPromise = openDb(store);
  return {
    // Map of hand ID -> saved value, for entries saved under `version`.
    async load(version) {
      const db = await dbPromise;
      const out = new Map();
      if (!db) return out;
      try {
        const req = db.transaction(store, 'readonly').objectStore(store).getAll();
        const rows = await new Promise((resolve, reject) => {
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
        rows.forEach(r => r.v === version && out.set(r.id, r.value));
      } catch {
        // an unreadable cache just means working things out again
      }
      return out;
    },
    async save(version, entries) {
      const db = await dbPromise;
      if (!db || !entries.length) return;
      try {
        const tx = db.transaction(store, 'readwrite');
        const os = tx.objectStore(store);
        entries.forEach(([id, value]) => os.put({ id, v: version, value }));
        await new Promise(resolve => {
          tx.oncomplete = resolve;
          tx.onerror = resolve;
          tx.onabort = resolve;
        });
      } catch {
        // not saved: worked out again next time
      }
    },
    async clear() {
      const db = await dbPromise;
      if (!db) return;
      try {
        db.transaction(store, 'readwrite').objectStore(store).clear();
      } catch {
        // nothing to clear
      }
    },
  };
}
