// Runs the sync engine in a real browser, with its database and window lock. The server and all records are made up.
import { STORAGE_KEY, emptyState } from '../../preview-v101/core.js';
import { localRecords, syncEngine } from '../../preview-v101/sync-engine.js';
import { SYNC_DB, syncStore } from '../../preview-v101/sync-store.js';
import { fakeServer } from '../../tests/support/sync-engine.mjs';

const check = (ok, what) => { if (!ok) throw Error('Sync engine check failed: ' + what); };
const same = (a, b, what) => check(JSON.stringify(a) === JSON.stringify(b), `${what}: ${JSON.stringify(a)?.slice(0, 200)}`);

export default async function () {
  const kept = JSON.stringify(Object.entries(localStorage).sort()), saved = localStorage.getItem(STORAGE_KEY);
  const databases = async () => (await indexedDB.databases()).map(d => d.name).sort();
  const before = await databases();
  check(!before.includes(SYNC_DB), 'the app made the sync database by itself');
  const exercises = [{ name: 'Press', muscle: 'Chest', sets: 3, min: 8, max: 12, rest: 90 }];
  const logs = Array.from({ length: 3000 }, (_, i) => ({ id: `log-${i}`, date: new Date(Date.UTC(2020, 0, 1 + Math.floor(i / 3))).toISOString().slice(0, 10),
    templateId: 'w1', exerciseIndex: 0, exerciseName: 'Press', muscle: 'Chest', set: 1 + i % 3, kg: 20, reps: 10, rpe: 7, rest: 90, notes: '', tempo: '' }));
  const phoneData = new Map([[STORAGE_KEY, JSON.stringify({ ...emptyState(), templates: [{ id: 'w1', name: 'Synthetic', day: 0, exercises }], logs })]]);
  // Records live in a stand-in here, so the page's own saved records can be shown to stay untouched.
  const storage = { getItem: key => phoneData.get(key) ?? null, setItem: (key, value) => phoneData.set(key, value) };
  const server = fakeServer(), open = () => syncEngine({ server, store: syncStore(), records: localRecords(storage) });
  const edit = change => { const state = JSON.parse(storage.getItem(STORAGE_KEY)); change(state); storage.setItem(STORAGE_KEY, JSON.stringify(state)); };
  const { put } = IDBObjectStore.prototype;
  let writes = 0;
  try {
    const engine = open();
    await engine.connect();
    same((await engine.sync()).sent, 3001, 'first upload');
    IDBObjectStore.prototype.put = function (...args) { writes++; return put.apply(this, args); };
    edit(s => { s.logs[7].reps = 11; });
    const started = performance.now();
    same((await open().sync()).sent, 1, 'one change after opening the app again');
    const time = performance.now() - started;
    check(writes < 10, `${writes} notes were written for one changed set`);

    // A failed write leaves the old notes whole.
    const store = syncStore(), old = await store.load(), [first, second] = old.memory.synced.keys(), synced = new Map(old.memory.synced);
    synced.set(first, { ...synced.get(first), version: 99 });
    synced.set(second, { ...synced.get(second), value: () => {} });
    let failed = false;
    await store.save(old, { link: { ...old.link, cursor: 0 }, memory: { ...old.memory, synced } }).catch(() => { failed = true; });
    const after = await store.load();
    check(failed, 'an impossible note was accepted');
    same([after.link, [...after.memory.synced]], [old.link, [...old.memory.synced]], 'notes after a failed write');

    // Two windows: one sync finishes before the next begins, and a disconnect waits for both.
    let running = 0;
    const { state, save } = server;
    server.state = async () => { check(++running === 1, 'two syncs ran at once'); await new Promise(r => setTimeout(r, 5)); running--; return state(); };
    server.save = async (...args) => { running++; await new Promise(r => setTimeout(r, 5)); running--; return save(...args); };
    edit(s => { s.logs[8].reps = 12; });
    const all = await Promise.all([open().sync(), open().sync(), open().disconnect(), open().sync()]);
    same(all.map(r => r?.sent ?? r?.status), [1, 0, undefined, 'off'], 'windows taking turns');
    same(await store.load(), null, 'notes after disconnecting');
    same([JSON.stringify(Object.entries(localStorage).sort()), localStorage.getItem(STORAGE_KEY)], [kept, saved], 'the page\'s own records');
    same(await databases(), [...before, SYNC_DB].sort(), 'databases');
    return `ok: one changed set synced in ${Math.round(time)} ms`;
  } finally {
    IDBObjectStore.prototype.put = put;
    await new Promise(resolve => { const gone = indexedDB.deleteDatabase(SYNC_DB); gone.onsuccess = gone.onerror = gone.onblocked = resolve; });
  }
}
