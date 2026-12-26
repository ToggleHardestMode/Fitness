// Runs one sync at a time: receive, merge, save on this device, then send. Not loaded by the app yet.
// Decision: docs/decisions/2026-12-26-optional-two-way-sync.md, step S4.
//
// Closing the app at any point is safe. Records are saved before the sync notes, so the next sync finds
// the same content on both sides and only updates its notes. A lost reply is found the same way.
import { STORAGE_KEY, emptyState, validateBackup } from './core.js';
import { stable } from './compare-exports.js';
import { markAccepted, mergeSync, newMemory, settleConflict } from './sync-merge.js';
import { SyncError } from './sync-server.js';

export const SYNC_FORMAT = 1;
const LOCK = 'fitnesspilot.preview.v101.sync', LOCK_WAIT = 60000;
const ROUNDS = 6, BATCH = 500, BATCH_TEXT = 1_000_000;

// The saved workout records. Reading, merging and saving happen without a pause, so an entry saved meanwhile is never lost.
export function localRecords(storage = globalThis.localStorage, onSaved = () => {}) {
  return {
    read() {
      const text = storage.getItem(STORAGE_KEY);
      try { return { text, state: text === null ? emptyState() : validateBackup(JSON.parse(text)) }; } catch {
        throw new SyncError('unreadable', 'The records on this device cannot be read, so sync stopped. Nothing was changed.');
      }
    },
    save(state, text) {
      const next = JSON.stringify(validateBackup(state));
      if (next === text) return;
      if (storage.getItem(STORAGE_KEY) !== text) throw new SyncError('changed', 'Your records changed meanwhile. Nothing was saved.');
      try { storage.setItem(STORAGE_KEY, next); } catch {
        throw new SyncError('full', 'This device has no room to save the synced records. Your records were left as they were.');
      }
      onSaved();
    },
  };
}

// The server refuses a whole request that contains half an emoji or a NUL character.
const sendable = ({ name, value }) => !/\\u(0000|d[89a-f])/.test(JSON.stringify([name, value]).replaceAll('\\\\', ''));

function batches(records) {
  const result = [];
  let size = Infinity;
  for (const record of records) {
    const length = JSON.stringify(record.value).length;
    if (size + length > BATCH_TEXT || result.at(-1).length === BATCH) { result.push([]); size = 0; }
    result.at(-1).push(record);
    size += length;
  }
  return result;
}

function merge(...args) {
  try { return mergeSync(...args); } catch (error) { throw new SyncError('unreadable', error.message); }
}

// Only one window syncs at a time. The others wait for their turn.
async function alone(locks, work) {
  if (!locks) throw new SyncError('unsupported', 'This browser cannot sync safely.');
  const signal = AbortSignal.timeout(LOCK_WAIT);
  let started = false;
  try { return await locks.request(LOCK, { signal }, () => { started = true; return work(); }); } catch (error) {
    if (!started && signal.aborted) throw new SyncError('busy', 'Another window is still syncing.');
    throw error;
  }
}
// Forgets the sync notes and login only. Records stay on this device and on the server.
// Await this before restoring a backup or resetting tracking, or the change would be sent to the other device.
export const disconnectSync = ({ store, locks = globalThis.navigator?.locks }) => alone(locks, () => store.clear());

export function syncEngine({ server, store, records, locks = globalThis.navigator?.locks, now = () => new Date() }) {
  async function checkServer(link) {
    const found = await server.state();
    if (found.format !== SYNC_FORMAT) throw new SyncError('outdated', 'Update the app to sync. Your records are saved on this device.');
    if (link && (found.copy !== link.copy || found.change < link.cursor))
      throw new SyncError('replaced', 'The sync server was replaced or went back in time. Sync stopped, and nothing was changed.');
    return found;
  }

  async function run(confirmed) {
    let saved = await store.load();
    if (!saved) return { status: 'off' };
    const keep = async next => { await store.save(saved, next); saved = next; };
    let received = 0, sent = 0;
    for (let round = 0; round < ROUNDS; round++) {
      await checkServer(saved.link);
      const pulled = await server.since(saved.link.cursor);
      const local = records.read(), merged = merge(local.state, saved.memory, pulled.records, { confirmed });
      if (merged.stopped) return { status: 'missing', missing: merged.stopped };
      if (merged.received) records.save(merged.state, local.text);
      received += merged.received;
      await keep({ link: { ...saved.link, cursor: pulled.cursor }, memory: merged.memory });

      const problems = merged.push.filter(p => !sendable(p)).map(({ name, kind }) => ({ name, kind, reason: 'text' }));
      const push = merged.push.filter(sendable);
      let again = false;
      for (const batch of batches(push)) {
        const { link, memory } = saved, { change, results } = await server.save(link.copy, link.format, batch);
        const accepted = batch.flatMap((p, i) => results[i].version ? [{ ...p, version: results[i].version }] : []);
        batch.forEach(({ name, kind }, i) => { if (results[i].refused === 'invalid') problems.push({ name, kind, reason: 'refused' }); });
        again ||= accepted.length > 0 || results.some(r => r.refused === 'version');
        sent += accepted.length;
        // If nobody else saved in between, there is no need to receive these records back.
        const cursor = change === link.cursor + accepted.length ? change : link.cursor;
        await keep({ link: { ...link, cursor }, memory: markAccepted(memory, accepted) });
      }
      if (again) continue;
      await keep({ ...saved, link: { ...saved.link, lastSync: now().toISOString() } });
      return { status: 'done', received, sent, conflicts: merged.conflicts, problems, waiting: merged.waiting.length };
    }
    return { status: 'unfinished', received, sent };
  }

  return {
    // Joins this device to the server. Nothing is sent or received until the first sync.
    connect: () => alone(locks, async () => {
      if (await store.load()) throw new SyncError('connected', 'This device is already connected.');
      const { copy, format } = await checkServer();
      await store.save(null, { link: { copy, format, cursor: 0, lastSync: null }, memory: newMemory() });
    }),
    disconnect: () => disconnectSync({ store, locks }),
    // Starts over from the server's records, so anything missing here comes back at the next sync.
    // Nothing is removed. A record that differs is asked about.
    rejoin: () => alone(locks, async () => {
      const saved = await store.load();
      if (saved) await store.save(saved, { link: { ...saved.link, cursor: 0, lastSync: null }, memory: newMemory() });
    }),
    // confirmed: names of missing records the owner agreed to remove everywhere.
    sync: ({ confirmed = [] } = {}) => alone(locks, () => run(confirmed)),
    // lastSync is null until the first full sync succeeds.
    status: () => alone(locks, async () => {
      const saved = await store.load();
      if (!saved) return { connected: false };
      const merged = mergeSync(records.read().state, saved.memory);
      return { connected: true, lastSync: saved.link.lastSync, conflicts: merged.conflicts ?? [], missing: merged.stopped ?? [] };
    }),
    // conflict: as shown to the owner. If either side has changed since, nothing is settled.
    settle: (conflict, value) => alone(locks, async () => {
      const saved = await store.load(), local = records.read();
      const shown = saved && mergeSync(local.state, saved.memory).conflicts?.find(c => c.name === conflict.name);
      if (!shown || stable([shown.local, shown.server]) !== stable([conflict.local, conflict.server]))
        throw new SyncError('changed', 'These records changed since they were shown. Check them again.');
      const next = settleConflict(local.state, saved.memory, conflict.name, value);
      records.save(next.state, local.text);
      await store.save(saved, { ...saved, memory: next.memory });
    }),
  };
}
