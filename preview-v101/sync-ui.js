// Runs sync for the app and keeps the Tools section up to date. Created only when a sync server is set.
import { STORAGE_KEY } from './core.js';
import { localRecords, syncEngine } from './sync-engine.js';
import { syncLogin } from './sync-login.js';
import { SyncError, syncServer } from './sync-server.js';
import { SYNC_MARK, markSyncUsed, syncStore, syncUsed } from './sync-store.js';

const AFTER_SAVE = 2000; // Several quick saves go out together.
const WINDOWS = 'fitnesspilot.preview.v101.sync'; // Other open windows of this app hear that the sync notes changed. No records are sent.
const OFF = { connected: false, lastSync: null, conflicts: [], missing: [] };

// onSaved: records arrived and were saved. changed: the section should be drawn again.
export function createSync({ config, onSaved, changed, message, confirm = globalThis.confirm, storage = localStorage,
  store = syncStore(), locks = navigator.locks, fetch, after = AFTER_SAVE,
  windows = globalThis.BroadcastChannel ? new BroadcastChannel(WINDOWS) : null }) {
  const login = syncLogin({ ...config, store, fetch }), records = localRecords(storage, onSaved);
  const engine = syncEngine({ server: syncServer({ ...config, token: login.token, fetch }), store, records, locks });
  const used = () => syncUsed(storage);
  let info = { ...OFF, known: !used(), busy: used(), error: null, problems: [] }, running = null, again = false, timer = null;
  const update = next => { info = { ...info, ...next }; changed(); };
  const explain = error => error instanceof SyncError ? error : new SyncError('unknown', 'Sync could not continue. Your records are saved on this device.');
  const refresh = async next => { const status = used() ? await engine.status() : OFF; update({ ...OFF, ...status, known: true, ...next }); };

  // One action at a time in this window. Every failure ends as a message, never as a lost record.
  async function act(work) {
    while (running) await running;
    clearTimeout(timer);
    running = (async () => {
      update({ busy: true });
      let error = null;
      try { await work(); } catch (problem) { error = explain(problem); }
      try { await refresh({ busy: false, error }); } catch (problem) { update({ busy: false, error: error ?? explain(problem) }); }
      return error;
    })();
    const error = await running;
    running = null;
    windows?.postMessage('changed');
    if (again) { again = false; void sync(); }
    return error;
  }
  const exchange = async options => { const { problems = [] } = await engine.sync(options); info.problems = problems; };
  // Nothing to do when this device is off, or until the owner signs in or answers.
  function sync() {
    if (running) { again = true; return Promise.resolve(); }
    if (!info.connected || info.error?.code === 'signin') return Promise.resolve();
    return act(() => exchange());
  }
  const settle = (index, side) => {
    const conflict = info.conflicts[index];
    return conflict && act(async () => { await engine.settle(conflict, conflict[side]); await exchange(); });
  };
  async function connect(email, password) {
    const joining = !info.connected;
    const error = await act(async () => {
      if (!used()) {
        await engine.disconnect(); // Notes left from an earlier time must not count as this device's last sync.
        try { markSyncUsed(true, storage); } catch { throw new SyncError('full', 'This device has no room to connect. Your records were left as they were.'); }
      }
      await login.signIn(email, password);
      if (joining) {
        await engine.connect();
        await refresh({ busy: true, error: null }); // The app must know at once that the first sync has not finished.
      }
      await exchange();
    });
    if (error && !info.connected) await store.clear().then(() => markSyncUsed(false, storage)).catch(() => {});
  }
  async function disconnect() {
    await login.signOut();
    return act(async () => { await engine.disconnect(); markSyncUsed(false, storage); });
  }
  const buttons = {
    now: () => act(() => exchange()),
    mine: index => settle(index, 'local'),
    theirs: index => settle(index, 'server'),
    'bring-back': () => act(async () => { await engine.rejoin(); await exchange(); }),
    'remove-all': () => {
      const shown = info.missing;
      if (shown.length && confirm(`Remove ${shown.length} record${shown.length === 1 ? '' : 's'} from both devices? This cannot be undone without a backup.`))
        return act(() => exchange({ confirmed: shown.map(m => m.name) }));
    },
    disconnect: () => confirm('Stop syncing on this device? Your records stay on this device and on the server.') && disconnect(),
  };

  document.addEventListener('click', event => {
    const button = event.target.closest?.('[data-sync]');
    if (button && !info.busy) void buttons[button.dataset.sync]?.(Number(button.dataset.index));
  });
  document.addEventListener('submit', event => {
    if (event.target.id !== 'sync-login-form') return;
    event.preventDefault();
    const { email, password } = event.target.elements;
    if (!info.busy) void connect(email.value.trim(), password.value);
  });
  // Another window finished a sync or settled a conflict. Read its notes, without the network, so the same pause shows here.
  if (windows) windows.onmessage = () => { if (!running) void refresh().catch(() => {}); }; // A running action reads them itself.
  windows?.unref?.(); // Only in the tests: an open channel must not keep Node running.
  window.addEventListener('online', () => { void sync(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) void sync(); });
  const open = () => act(async () => { if (used() && (await engine.status()).connected) await exchange(); });
  // Another window connected or disconnected this device. Until its state is read here, no target may show.
  window.addEventListener('storage', event => {
    if (event.key !== SYNC_MARK) return;
    if (used()) update({ known: false });
    void open();
  });
  if (used()) void Promise.resolve().then(open); // After the app has drawn itself once.

  return {
    get info() { return info; },
    // Called after every save in the app.
    saved() { if (info.connected) { clearTimeout(timer); timer = setTimeout(() => { void sync(); }, after); } },
    // A restore or reset must stay on this device, so sync is disconnected before it is saved.
    async replaceRecords(apply) {
      if (!used()) return apply();
      const before = storage.getItem(STORAGE_KEY);
      if (info.connected) message('Stopping sync first…');
      const error = await disconnect();
      if (error) return message(`Nothing was replaced. ${error.message}`, true);
      if (storage.getItem(STORAGE_KEY) !== before) return message('Your records changed while sync was stopping. Check them, then try again.', true);
      apply();
    },
  };
}
