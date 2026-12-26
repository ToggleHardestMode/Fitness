// A made-up phone and PC for the sync engine tests: storage, sync notes, window lock and server, all in memory.
import { STORAGE_KEY, emptyState, validateBackup } from '../../preview-v101/core.js';
import { localRecords, syncEngine } from '../../preview-v101/sync-engine.js';

export class Killed extends Error {}
// Same answers as save_records in supabase/migrations. qa/sync-server runs the engine against the real one.
export function fakeServer() {
  const rows = new Map(), own = { copy: 'copy-1', format: 1, change: 0 };
  return {
    rows, own,
    async state() { return { ...own }; },
    async since(cursor) {
      const records = [...rows.values()].filter(r => r.change > cursor).sort((a, b) => a.change - b.change);
      return structuredClone({ records: records.map(({ change, ...r }) => r), cursor: records.at(-1)?.change ?? cursor });
    },
    async save(copy, format, items) {
      const results = items.map(({ name, kind, value, expected }) => {
        if (value?.notes === 'refuse me') return { refused: 'invalid' };
        if ((rows.get(name)?.version ?? 0) !== expected) return { refused: 'version' };
        rows.set(name, structuredClone({ name, kind, value, version: expected + 1, change: ++own.change }));
        return { version: expected + 1 };
      });
      return { change: own.change, results };
    },
  };
}
const queue = () => {
  let last = Promise.resolve();
  return { request: (name, options, work) => { const run = last.then(work); last = run.catch(() => {}); return run; } };
};
function memoryStore() {
  let kept = null;
  return {
    async load() { return kept && { link: kept.link, memory: { synced: new Map(kept.memory.synced), held: new Map(kept.memory.held) } }; },
    async save(before, next) { kept = structuredClone(next); },
    async clear() { kept = null; },
  };
}
// step(name) runs at every point where a closed app or lost connection could stop a sync.
export function device(server, state = emptyState(), step = () => {}) {
  const saved = new Map([[STORAGE_KEY, JSON.stringify(validateBackup(state))]]), store = memoryStore(), locks = queue();
  const storage = { getItem: key => saved.get(key) ?? null, setItem: (key, value) => { saved.set(key, value); }, removeItem: key => saved.delete(key) };
  const watch = (target, names, label) => Object.fromEntries(Object.entries(target).map(([name, call]) => [name, !names.includes(name) ? call
    : async (...args) => { await d.step(`before ${label} ${name}`); const answer = await call(...args); await d.step(`after ${label} ${name}`); return answer; }]));
  const d = {
    step, storage, store,
    get state() { return JSON.parse(storage.getItem(STORAGE_KEY)); },
    set state(next) { storage.setItem(STORAGE_KEY, JSON.stringify(validateBackup(next))); },
    // Another window of the same app, or the app opened again after it was closed.
    open: () => syncEngine({ server: watch(server, ['state', 'since', 'save'], 'server'), store: watch(store, ['save'], 'notes'),
      records: localRecords(storage, () => d.step('after records save')), locks }),
  };
  return Object.assign(d, { engine: d.open() });
}
