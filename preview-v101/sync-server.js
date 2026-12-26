// Talks to the private sync server from supabase/migrations. Not loaded by the app yet.
// Record details travel in request bodies only. The one thing in a web address is a change number.
export class SyncError extends Error {
  // code: offline, signin, refused, replaced, outdated, server or unreadable
  constructor(code, message) { super(message); this.code = code; }
}
const PAGE = 1000, TIMEOUT = 20000;
const whole = (n, from) => Number.isSafeInteger(n) && n >= from;
const unreadable = () => new SyncError('unreadable', 'The sync server sent something this app cannot read. Nothing was changed.');

// token: returns the signed-in owner's access token, or null when signed out.
export function syncServer({ url, key, token, fetch = globalThis.fetch.bind(globalThis) }) {
  async function call(path, body) {
    const access = await token();
    if (!access) throw new SyncError('signin', 'Sign in to sync.');
    let response, data;
    try {
      response = await fetch(url + '/rest/v1/' + path, {
        method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), signal: AbortSignal.timeout(TIMEOUT),
        cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        headers: { apikey: key, Authorization: `Bearer ${access}`, ...(body && { 'Content-Type': 'application/json' }) },
      });
      data = await response.text();
    } catch { throw new SyncError('offline', 'The sync server cannot be reached. Your records are saved on this device.'); }
    if (response.status === 401) throw new SyncError('signin', 'Sign in again to sync.');
    if (response.status === 403) throw new SyncError('refused', 'This account cannot use this sync server.');
    if (response.status === 409) throw new SyncError('replaced', 'The sync server was replaced or changed. Sync stopped.');
    if (!response.ok) throw new SyncError('server', `The sync server had a problem (${response.status}). Sync will try again later.`);
    try { return JSON.parse(data); } catch { throw unreadable(); }
  }
  return {
    // Which server this is, or an error if the account has no records there.
    async state() {
      const rows = await call('sync_state?select=copy_id,format,change');
      if (!Array.isArray(rows)) throw unreadable();
      if (!rows.length) throw new SyncError('refused', 'This account cannot use this sync server.');
      const { copy_id: copy, format, change } = rows[0] ?? {};
      if (typeof copy !== 'string' || !whole(format, 1) || !whole(change, 0)) throw unreadable();
      return { copy, format, change };
    },
    // Every record changed after this change number, newest version only.
    async since(cursor) {
      const found = new Map();
      for (;;) {
        const rows = await call(`records?select=key,value,version,change&change=gt.${cursor}&order=change&limit=${PAGE}`);
        if (!Array.isArray(rows)) throw unreadable();
        if (!rows.length) return { records: [...found.values()], cursor };
        for (const row of rows) {
          const { key: parts, value, version, change } = row ?? {};
          if (!Array.isArray(parts) || !whole(change, cursor + 1)) throw unreadable();
          const name = JSON.stringify(parts);
          found.set(name, { name, kind: parts[0], value, version });
          cursor = change;
        }
      }
    },
    // One answer per record, in order: { version } or { refused }.
    async save(copy, format, records) {
      const items = records.map(({ name, value, expected }) => ({ key: JSON.parse(name), value, expected }));
      const reply = await call('rpc/save_records', { copy, format, items });
      if (!whole(reply?.change, 0) || !Array.isArray(reply.results) || reply.results.length !== items.length ||
        !reply.results.every((r, i) => r?.version === items[i].expected + 1 || r?.refused === 'version' || r?.refused === 'invalid'))
        throw unreadable();
      return reply;
    },
  };
}
