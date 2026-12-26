// The owner's sign-in for sync. The password is sent once and never kept. Loaded only when a sync server is set.
import { SyncError } from './sync-server.js';

const EARLY = 60000; // Renew a minute before the login runs out.

export function syncLogin({ url, key, store, fetch = globalThis.fetch.bind(globalThis), now = Date.now }) {
  async function ask(path, body, access, wait = 20000) {
    try {
      const response = await fetch(url + '/auth/v1/' + path, { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(wait),
        cache: 'no-store', credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer',
        headers: { apikey: key, 'Content-Type': 'application/json', ...(access && { Authorization: `Bearer ${access}` }) } });
      return { status: response.status, data: await response.json().catch(() => null) };
    } catch { throw new SyncError('offline', 'The sync server cannot be reached. Your records are saved on this device.'); }
  }
  async function keep({ status, data }, refused) {
    if (status === 429) throw new SyncError('server', 'Too many tries. Wait a few minutes, then try again.');
    if (status >= 400 && status < 500) throw new SyncError('signin', refused);
    const { access_token: access, refresh_token: refresh, expires_in: seconds } = data ?? {};
    if (status !== 200 || typeof access !== 'string' || typeof refresh !== 'string' || !(seconds > 0))
      throw new SyncError('server', 'The sync server could not sign you in. Try again later.');
    await store.saveLogin({ access, refresh, until: now() + seconds * 1000 });
    return access;
  }
  return {
    signIn: async (email, password) => { await keep(await ask('token?grant_type=password', { email, password }), 'The email or password is wrong.'); },
    // The engine asks for this inside its window lock, so two windows never renew at once.
    async token() {
      const login = await store.login();
      if (!login) return null;
      if (login.until - now() > EARLY) return login.access;
      return keep(await ask('token?grant_type=refresh_token', { refresh_token: login.refresh }), 'Sign in again to sync.');
    },
    // Best effort: being offline must not stop a device from disconnecting.
    async signOut() {
      try { const login = await store.login(); if (login) await ask('logout?scope=local', {}, login.access, 5000); } catch { /* It runs out by itself. */ }
    },
  };
}
