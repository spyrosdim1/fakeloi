// Αποθήκευση στο κινητό (IndexedDB), με εναλλακτική το localStorage.
const DB = 'fakeloi', STORE = 'kv', KEY = 'state';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idb(mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const r = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(r && r.result);
    tx.onerror = () => reject(tx.error);
  });
}

export async function load() {
  try {
    const v = await idb('readonly', (s) => s.get(KEY));
    if (v) return v;
  } catch (_) { /* πέφτουμε στο localStorage */ }
  try {
    const raw = localStorage.getItem(DB);
    return raw ? JSON.parse(raw) : null;
  } catch (_) { return null; }
}

export async function save(state) {
  const copy = JSON.parse(JSON.stringify(state));
  try { await idb('readwrite', (s) => s.put(copy, KEY)); return; } catch (_) { /* fallback */ }
  try { localStorage.setItem(DB, JSON.stringify(copy)); } catch (_) { /* τίποτα */ }
}

export async function persist() {
  try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (_) {}
  return false;
}
