// Where a device keeps its sync notes: the last synced copy, open conflicts and its place on the server.
// This is a separate database. The workout records themselves stay where they are.
export const SYNC_DB = 'fitnesspilot.preview.v101.sync.v1';
const PARTS = ['link', 'synced', 'held'];

// Set just before this device connects and removed after it disconnects. It can be read at once, so a device that does not
// use sync works exactly as without it: nothing is opened, checked or drawn again. If it is lost, connecting starts afresh.
export const SYNC_MARK = 'fitnesspilot.preview.v101.sync.used.v1';
export const syncUsed = (storage = globalThis.localStorage) => storage.getItem(SYNC_MARK) !== null;
export function markSyncUsed(used, storage = globalThis.localStorage) {
  if (used) storage.setItem(SYNC_MARK, '1');
  else storage.removeItem(SYNC_MARK);
}

const open = idb => new Promise((resolve, reject) => {
  const request = idb.open(SYNC_DB, 1);
  request.onupgradeneeded = () => { for (const part of PARTS) request.result.createObjectStore(part); };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export function syncStore(idb = globalThis.indexedDB) {
  // Everything in one step is written together, or not at all.
  async function step(mode, work) {
    const db = await open(idb);
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(PARTS, mode), [link, synced, held] = PARTS.map(part => tx.objectStore(part));
        let result, failure;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(failure ?? tx.error ?? Error('The sync notes could not be saved.'));
        // Without the abort, whatever was written before an error would still be kept.
        try { result = work({ link, synced, held }); } catch (error) { failure = error; tx.abort(); }
      });
    } finally { db.close(); }
  }
  return {
    // { link, memory }, or null when this device is not connected.
    async load() {
      const read = await step('readonly', ({ link, synced, held }) => ({ link: link.get('link'),
        lists: [synced, held].map(part => [part.getAllKeys(), part.getAll()]) }));
      if (!read.link.result) return null;
      const [synced, held] = read.lists.map(([keys, values]) => new Map(keys.result.map((key, i) => [key, values.result[i]])));
      return { link: read.link.result, memory: { synced, held } };
    },
    // The signed-in owner's login, kept until this device is disconnected.
    async login() { return (await step('readonly', ({ link }) => link.get('login'))).result ?? null; },
    async saveLogin(login) { await step('readwrite', ({ link }) => { link.put(login, 'login'); }); },
    // Only what differs from before is written, so saving one set stays quick after years of records.
    async save(before, { link, memory }) {
      await step('readwrite', stores => {
        stores.link.put(link, 'link');
        for (const part of ['synced', 'held']) {
          const old = before?.memory[part] ?? new Map();
          for (const [name, entry] of memory[part]) if (old.get(name) !== entry) stores[part].put(entry, name);
          for (const name of old.keys()) if (!memory[part].has(name)) stores[part].delete(name);
        }
      });
    },
    async clear() { await step('readwrite', stores => { for (const part of PARTS) stores[part].clear(); }); },
  };
}
