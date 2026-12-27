import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { SYNC_SERVER } from '../preview-v101/sync-config.js';
import { syncLogin } from '../preview-v101/sync-login.js';
import { describe, syncPanel, syncTime } from '../preview-v101/sync-view.js';
import { createSync } from '../preview-v101/sync-ui.js';
import { set, start, symptom, workout } from './support/sync-devices.mjs';

const read = name => readFileSync(new URL('../preview-v101/' + name, import.meta.url), 'utf8');
const info = more => ({ connected: true, busy: false, error: null, lastSync: '2026-12-01T06:05:00.000Z', conflicts: [], missing: [], problems: [], ...more });
const panel = (more, state = start({})) => syncPanel(state, info(more), () => 'today');
const name = (...parts) => JSON.stringify(parts);

test('only the main page may reach the one sync address, and nothing secret is in the app', () => {
  const { origin, hostname } = new URL(SYNC_SERVER.url);
  assert.equal(SYNC_SERVER.url, origin);
  assert.match(origin, /^https:\/\/[a-z0-9]{20}\.supabase\.co$/);
  assert.match(SYNC_SERVER.key, /^sb_publishable_[\w-]+$/);
  assert.equal(read('index.html').match(/connect-src ([^;"]*)/)[1], `'self' ${origin}`);
  for (const file of readdirSync(new URL('../preview-v101/', import.meta.url)).filter(f => /\.(html|js)$/.test(f))) {
    if (!['index.html', 'sync-config.js'].includes(file)) assert.ok(!read(file).includes(hostname), file);
    assert.doesNotMatch(read(file), /sb_secret_|service_role/, file);
  }
});

test('without a sync server the app has no sync section, storage or connection', () => {
  assert.equal(syncPanel(start({}), null, () => ''), '');
  assert.match(read('actions.js'), /sync: startSync = SYNC_SERVER && createSync/);
  assert.match(read('encrypted-backup-ui.js'), /if\(SYNC_SERVER\)await disconnectSync/);
});

test('signed out, the section says what is stored where and offers sign-in', () => {
  const html = panel({ connected: false, error: { message: 'The email or password is <wrong>.' } });
  assert.match(html, /Sync is off on this device/);
  assert.match(html, /anyone with your login could read them/);
  assert.match(html, /is &lt;wrong&gt;/);
  assert.match(html, /autocomplete="current-password"/);
  assert.doesNotMatch(html, /data-sync/);
  assert.match(panel({ error: { code: 'signin', message: 'Sign in again to sync.' } }), /sync-login-form/);
  assert.match(panel({ lastSync: null }), /first sync has not finished/);
});

test('a conflict shows both values, and text from a record is never markup', () => {
  const state = start({ templates: [workout('w1', '<img src=x>')] }), local = set(1, { reps: 9, notes: '<b>x</b>' });
  const conflict = { name: name('set', '2026-12-01', 'w1', 0, 1), kind: 'set', local, server: { ...local, reps: 11, notes: '' }, reason: null };
  assert.deepEqual(describe(state, conflict), { label: 'Press · set 1 · 2026-12-01', lines: [['Reps', '9', '11'], ['Notes', '<b>x</b>', 'blank']] });
  const html = panel({ conflicts: [conflict] }, state);
  assert.match(html, /1 record needs your choice/);
  assert.match(html, /&lt;b&gt;x&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>|<img/);
  assert.match(panel({ conflicts: [{ ...conflict, server: null }] }, state), /removed on the other one.*Remove it here too/);
  assert.match(panel({ conflicts: [{ ...conflict, local: null }] }, state), /Removed on this device.*Keep it removed/);
  const blocked = panel({ conflicts: [{ ...conflict, reason: 'Two <open> clearances.' }] }, state);
  assert.match(blocked, /Two &lt;open&gt; clearances/);
  assert.doesNotMatch(blocked, /data-sync="(mine|theirs)"/);
});

test('every kind of record has a plain name and shows what differs', () => {
  const state = start({ templates: [workout('w1', 'Upper'), workout('w2', 'Lower')] }), entry = symptom(1);
  const cases = [
    [{ name: name('schedule', '1'), kind: 'schedule', local: { key: '1', value: null }, server: { key: '1', value: 'w2' } }, ['Workout', 'Rest day', 'Lower']],
    [{ name: name('checkin', '2026-12-01'), kind: 'checkin', local: { date: '2026-12-01', weight: 80 }, server: { date: '2026-12-01', weight: 81 } }, ['Weight', '80', '81']],
    [{ name: name('symptom', '2026-12-01', 'after', null, null), kind: 'symptom', local: entry, server: { ...entry, numbness: true } }, ['Numbness', 'no', 'yes']],
    [{ name: name('active', 'w1|0'), kind: 'active', local: { key: 'w1|0', value: 2 }, server: { key: 'w1|0', value: 3 } }, ['Sets', '2', '3']],
    [{ name: name('step', 'w1|1'), kind: 'step', local: { key: 'w1|1', value: 1 }, server: { key: 'w1|1', value: 2.5 } }, ['Kg', '1', '2.5']],
    [{ name: name('setting', 'progressionStepKg'), kind: 'setting', local: { key: 'progressionStepKg', value: 1 }, server: { key: 'progressionStepKg', value: 2 } }, ['Value', '1', '2']],
    [{ name: name('workout', 'w1'), kind: 'workout', local: workout('w1', 'Upper'), server: workout('w1', 'Upper', 4) },
      ['Exercise 1', 'Press · 3 sets · 8–12 · 90s rest', 'Press · 4 sets · 8–12 · 90s rest']],
  ];
  for (const [conflict, line] of cases) {
    const { label, lines } = describe(state, conflict);
    assert.ok(label.length > 3, conflict.kind);
    assert.deepEqual(lines[0], line, conflict.kind);
  }
});

test('missing records are named, even when their workout is gone too', () => {
  const gone = [{ name: name('workout', 'w1'), kind: 'workout', value: workout('w1', 'Upper') },
    { name: name('set', '2026-12-01', 'w1', 0, 1), kind: 'set', value: set(1) }];
  const html = panel({ missing: gone }, start({ templates: [] }));
  assert.match(html, /2 records are missing on this device/);
  assert.match(html, /<li>Upper<\/li><li>Press · set 1 · 2026-12-01<\/li>/);
  assert.match(html, /Nothing was removed from the other device/);
});

test('the last sync time is short', () => {
  const at = new Date(2026, 11, 1, 14, 5);
  assert.match(syncTime(at.toISOString(), new Date(2026, 11, 1, 20)), /^today, 2:05/);
  assert.match(syncTime(at.toISOString(), new Date(2026, 11, 2, 9)), /^1 Dec, 2:05/);
});

test('sign-in keeps no password, renews early, and explains each failure', async () => {
  let kept = null, time = 0, answer = { status: 200, body: { access_token: 'a1', refresh_token: 'r1', expires_in: 3600 } };
  const sent = [], store = { login: async () => kept, saveLogin: async login => { kept = login; } };
  const login = syncLogin({ url: 'https://sync.example.test', key: 'public', store, now: () => time,
    fetch: async (url, options) => { sent.push([url, options.body]); if (answer instanceof Error) throw answer; return new Response(JSON.stringify(answer.body), { status: answer.status }); } });
  assert.equal(await login.token(), null);
  await login.signIn('owner@example.test', 'made-up password');
  assert.deepEqual(kept, { access: 'a1', refresh: 'r1', until: 3600000 });
  assert.doesNotMatch(sent[0][0], /owner|password=|made-up/);
  assert.equal(await login.token(), 'a1');
  assert.equal(sent.length, 1);
  time = 3545000;
  answer.body = { access_token: 'a2', refresh_token: 'r2', expires_in: 3600 };
  assert.equal(await login.token(), 'a2');
  assert.deepEqual([JSON.parse(sent[1][1]), kept.refresh], [{ refresh_token: 'r1' }, 'r2']);
  for (const [status, body, code] of [[400, {}, 'signin'], [422, {}, 'signin'], [429, {}, 'server'], [500, {}, 'server'], [200, {}, 'server'], [200, null, 'server']]) {
    answer = { status, body };
    await assert.rejects(login.signIn('a', 'b'), { code });
  }
  answer = Error('no network');
  await assert.rejects(login.signIn('a', 'b'), { code: 'offline' });
  await login.signOut();
  assert.equal(kept.access, 'a2', 'a failed sign-in keeps the earlier login');
});

test('while a device joins, the app is told at once that its first sync is not finished', async t => {
  const page = { addEventListener() {}, hidden: false }, had = [globalThis.document, globalThis.window];
  let submit;
  globalThis.window = page;
  globalThis.document = { ...page, addEventListener: (type, run) => { if (type === 'submit') submit = run; } };
  t.after(() => { [globalThis.document, globalThis.window] = had; });
  let saved = null, login = null, release;
  const held = new Promise(resolve => { release = resolve; });
  const store = { load: async () => saved, save: async (_, next) => { saved = next; }, clear: async () => { saved = login = null; },
    login: async () => login, saveLogin: async next => { login = next; } };
  const json = data => new Response(JSON.stringify(data));
  const fetch = async url => {
    if (url.includes('/auth/')) return json({ access_token: 'a', refresh_token: 'r', expires_in: 3600 });
    if (url.includes('sync_state')) return json([{ copy_id: 'copy', format: 1, change: 0 }]);
    await held;
    return url.includes('save_records') ? json({ results: [], change: 0 }) : json([]);
  };
  const seen = [], wait = async done => { for (let i = 0; i < 200 && !done(); i++) await new Promise(r => setTimeout(r, 5)); assert.ok(done()); };
  const sync = createSync({ config: { url: 'https://sync.example.test', key: 'public' }, onSaved() {}, message() {}, store, fetch,
    changed: () => seen.push(sync.info), storage: { getItem: () => null, setItem() {} }, locks: { request: async (name, options, run) => run() } });
  await wait(() => !sync.info.busy);
  assert.equal(sync.info.connected, false);
  submit({ target: { id: 'sync-login-form', elements: { email: { value: 'owner@example.test' }, password: { value: 'made-up' } } }, preventDefault() {} });
  await wait(() => saved);
  await wait(() => sync.info.connected);
  assert.deepEqual([sync.info.lastSync, sync.info.busy], [null, true]);
  release();
  await wait(() => !sync.info.busy);
  assert.ok(sync.info.lastSync);
  assert.equal(sync.info.error, null);
});
