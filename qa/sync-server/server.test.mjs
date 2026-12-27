// Checks the private sync server on this computer only. All accounts and records are made up.
// Run: see README.md in this folder. It refuses any address that is not this computer.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test, { before } from 'node:test';
import { splitRecords } from '../../preview-v101/sync-merge.js';
import { syncLogin } from '../../preview-v101/sync-login.js';
import { syncServer } from '../../preview-v101/sync-server.js';
import { clearance, equal, set, start, symptom, workout } from '../../tests/support/sync-devices.mjs';
import { Killed, device } from '../../tests/support/sync-engine.mjs';

const { API_URL, PUBLISHABLE_KEY, SECRET_KEY, CONTAINER_TOOL = 'podman' } = process.env;
assert.equal(new URL(API_URL).hostname, '127.0.0.1', 'these tests run only against this computer');

async function request(path, { token, key = PUBLISHABLE_KEY, method = 'GET', body, headers } = {}) {
  const response = await fetch(API_URL + path, { method, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    headers: { apikey: key, ...(token && { Authorization: `Bearer ${token}` }), 'Content-Type': 'application/json', ...headers } });
  const text = await response.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* Not JSON. */ }
  return { status: response.status, data, headers: response.headers };
}
const password = randomBytes(24).toString('base64url');
async function account(name) {
  const email = `${name}-${randomBytes(4).toString('hex')}@example.test`;
  const made = await request('/auth/v1/admin/users', { key: SECRET_KEY, method: 'POST', body: { email, password, email_confirm: true } });
  assert.equal(made.status, 200, JSON.stringify(made.data));
  const session = await request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  assert.equal(session.status, 200, JSON.stringify(session.data));
  return { id: made.data.id, email, token: session.data.access_token };
}
const save = (who, items, more = {}) => request('/rest/v1/rpc/save_records',
  { token: who?.token, method: 'POST', body: { copy, format: 1, items, ...more } });
const saved = async (who, items) => {
  const { status, data } = await save(who, items);
  assert.equal(status, 200, JSON.stringify(data));
  return data.results;
};
const rows = async (who, query = '') => (await request(`/rest/v1/records?select=key,value,version,change&order=change${query}`, { token: who.token })).data;
const item = (kind, value, expected = 0) => ({ key: JSON.parse([...splitRecords({ [kind]: [value] }).keys()][0]), value, expected });
let day = 0;
// Every test uses its own dates, so the tests cannot disturb each other.
const newDate = () => new Date(Date.UTC(2001, 0, ++day)).toISOString().slice(0, 10);

let owner, second, copy;
before(async () => {
  [owner, second] = await Promise.all([account('owner'), account('second')]);
  await sql(`insert into public.sync_state (owner) values ('${owner.id}')`);
  copy = (await request('/rest/v1/sync_state?select=copy_id', { token: owner.token })).data[0].copy_id;
});
// Setup only, as the project's owner would do it in the SQL editor.
async function sql(text) {
  const { execFileSync } = await import('node:child_process');
  return execFileSync(CONTAINER_TOOL, ['exec', '-i', 'supabase_db_fitnesspilot-sync-test', 'psql', '-U', 'postgres', '-qAtv', 'ON_ERROR_STOP=1'],
    { input: text, encoding: 'utf8' }).trim();
}

test('a visitor cannot read, count, change or save anything', async () => {
  await saved(owner, [item('logs', set(1, { date: newDate() }))]);
  for (const table of ['records', 'sync_state']) {
    for (const [method, body] of [['GET'], ['HEAD'], ['POST', { owner: owner.id }], ['PATCH', { change: 1 }], ['DELETE']]) {
      const { status, data, headers } = await request(`/rest/v1/${table}?owner=eq.${owner.id}`, { method, body, headers: { Prefer: 'count=exact' } });
      assert.equal(status, 401, `${method} ${table}`);
      assert.doesNotMatch(JSON.stringify(data) + (headers.get('content-range') ?? ''), /2001-|\/\d/);
    }
  }
  assert.equal((await save(null, [])).status, 401);
  assert.equal((await request('/rest/v1/rpc/sync_key', { method: 'POST', body: { kind: 'set', value: {} } })).status, 401);
});

test('a second account sees nothing and cannot save, even with the right server ID', async () => {
  assert.ok((await rows(owner)).length);
  for (const table of ['records', 'sync_state']) {
    const { status, data, headers } = await request(`/rest/v1/${table}`, { token: second.token, headers: { Prefer: 'count=exact' } });
    assert.deepEqual([status, data, headers.get('content-range')], [200, [], '*/0']);
  }
  const { status, data } = await save(second, [item('logs', set(1, { date: newDate() }))]);
  assert.equal(status, 403);
  assert.match(data.message, /no records here/);
  await assert.rejects(sql(`insert into public.sync_state (owner) values ('${second.id}')`), /sync_state_one_owner/);
});

test('direct writes are refused, even for the owner, and so is the secret key', async () => {
  const [row] = await rows(owner), full = { owner: owner.id, key: ['set', 'x'], value: {}, version: 1, change: 999999 };
  for (const [table, body] of [['records', full], ['sync_state', { owner: owner.id, change: 5 }]])
    for (const [method, query] of [['POST', ''], ['PATCH', `?owner=eq.${owner.id}`], ['DELETE', `?owner=eq.${owner.id}`]])
      for (const who of [{ token: owner.token }, { token: second.token }, { key: SECRET_KEY }]) {
        const { status, data } = await request(`/rest/v1/${table}${query}`, { ...who, method, body: method === 'DELETE' ? undefined : body });
        assert.deepEqual([status, data.code], [403, '42501'], `${method} ${table}`);
      }
  assert.equal((await request('/rest/v1/records', { key: SECRET_KEY })).status, 403);
  assert.deepEqual((await rows(owner))[0], row);
});

test('nobody can sign up, with or without an email', async () => {
  for (const body of [{ email: 'new@example.test', password }, {}]) {
    const { status, data } = await request('/auth/v1/signup', { method: 'POST', body });
    assert.ok(status >= 400 && status < 500, JSON.stringify(data));
    assert.match(data.error_code, /signup_disabled|anonymous_provider_disabled|email_provider_disabled/);
  }
  assert.ok((await request('/auth/v1/otp', { method: 'POST', body: { email: 'new@example.test', create_user: true } })).status >= 400);
  assert.equal(await sql('select count(*) from auth.users'), '2');
});

test('no other table or function is open to visitors or accounts', async () => {
  assert.equal(await sql(`select string_agg(grantee || ' ' || privilege_type || ' ' || table_name, ',' order by grantee, table_name)
    from information_schema.role_table_grants where table_schema = 'public' and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')`),
  'authenticated SELECT records,authenticated SELECT sync_state');
  assert.equal(await sql(`select string_agg(r || ' ' || p.proname, ',') from pg_proc p, unnest(array['anon','authenticated','service_role']) r
    where p.pronamespace = 'public'::regnamespace and has_function_privilege(r, p.oid, 'execute')`), 'authenticated save_records');
  assert.equal(await sql(`select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity`), '0');
});

test('a save is accepted once, and an outdated one is refused by itself', async () => {
  const log = set(1, { date: newDate() }), other = set(1, { date: newDate() });
  assert.deepEqual(await saved(owner, [item('logs', log)]), [{ version: 1 }]);
  assert.deepEqual(await saved(owner, [item('logs', log)]), [{ refused: 'version' }], 'a repeat after a lost reply does not save twice');
  assert.deepEqual(await saved(owner, [item('logs', { ...log, reps: 9 }, 1), item('logs', { ...log, reps: 8 }, 1), item('logs', other)]),
    [{ version: 2 }, { refused: 'version' }, { version: 1 }]);
  const gone = { ...item('logs', log, 2), value: null };
  assert.deepEqual(await saved(owner, [gone]), [{ version: 3 }]);
  const row = (await rows(owner)).find(r => JSON.stringify(r.key) === JSON.stringify(gone.key));
  assert.deepEqual([row.value, row.version], [null, 3], 'a removed record leaves a marker');
  assert.deepEqual(await saved(owner, [item('logs', log, 3)]), [{ version: 4 }], 'and can be saved again');
});

test('a record that does not fit is refused by itself, and the rest are saved', async () => {
  const good = () => item('logs', set(1, { date: newDate() })), fine = good(), last = good(), log = good().value, base = item('logs', log);
  const bad = [null, 3, [], {}, { ...base, expected: -1 }, { ...base, expected: 'x' }, { ...base, expected: 1.5 }, { ...base, expected: 1e12 },
    { ...base, expected: undefined },
    { ...base, value: undefined }, { ...base, value: null }, { ...base, value: 'text' }, { ...base, value: [] }, { ...base, key: ['set'] },
    { ...base, key: ['food', ...base.key.slice(1)] }, { ...base, key: [...base.key, 1] }, { ...base, key: 'set' }, { ...base, value: { ...log, set: 2 } },
    { ...base, key: ['set', null, null, null, null], value: {} }, { ...base, key: ['set', log.date, null, 0, 1], value: { ...log, templateId: null } },
    { key: ['setting', 'reminder'], value: { key: 'reminder', value: 1 }, expected: 0 },
    { ...base, value: { ...log, notes: 'x'.repeat(530000) } }];
  const results = await saved(owner, [fine, ...bad, last]);
  assert.deepEqual(results, [{ version: 1 }, ...bad.map(() => ({ refused: 'invalid' })), { version: 1 }]);
});

test('the wrong server, an old app, and oversized or unreadable requests save nothing', async () => {
  const items = [item('logs', set(1, { date: newDate() }))], count = (await rows(owner)).length;
  for (const more of [{ copy: '00000000-0000-4000-8000-000000000000' }, { copy: null }, { format: 0 }, { format: 2 }, { format: null }])
    assert.equal((await save(owner, items, more)).status, 409, JSON.stringify(more));
  const text = notes => [{ ...items[0], value: { ...items[0].value, notes } }];
  for (const wrong of [null, {}, 'x', Array(501).fill(items[0]), text('half \ud83d'), text('nul \0')]) assert.equal((await save(owner, wrong)).status, 400);
  assert.equal((await save({ token: owner.token.slice(0, -4) + 'AAAA' }, items)).status, 401);
  assert.equal((await rows(owner)).length, count);
});

test('saves at the same moment take turns: one winner, and change numbers without gaps', async () => {
  const log = set(1, { date: newDate() });
  const race = await Promise.all(Array.from({ length: 20 }, (_, i) => saved(owner, [item('logs', { ...log, reps: i + 1 })])));
  assert.equal(race.flat().filter(r => r.version === 1).length, 1);
  // A reader that follows the change number while others save must see every record.
  const many = Array.from({ length: 60 }, () => item('logs', set(1, { date: newDate() }))), seen = new Set();
  let cursor = 0, saving = true;
  const read = async () => { for (const r of await rows(owner, `&change=gt.${cursor}&limit=7`)) { seen.add(JSON.stringify(r.key)); cursor = r.change; } };
  await Promise.all([Promise.all(many.map(m => saved(owner, [m]))).then(() => { saving = false; }), (async () => { while (saving) await read(); })()]);
  for (let last = -1; last !== cursor;) { last = cursor; await read(); }
  for (const m of many) assert.ok(seen.has(JSON.stringify(m.key)));
  const state = (await request('/rest/v1/sync_state?select=change', { token: owner.token })).data[0];
  assert.equal(state.change, cursor);
});

// The app's own sync engine against this server, as two devices would use it.
test('two devices end with the same records, through conflicts, removals and lost replies', async () => {
  await sql('delete from public.records; update public.sync_state set change = 0');
  let seed = 20261227, asked = 0, lost = 0;
  const random = n => (seed = seed * 48271 % 2147483647) % n;
  const server = syncServer({ url: API_URL, key: PUBLISHABLE_KEY, token: async () => owner.token });
  const phone = device(server, start({ templates: [workout('w1'), workout('w2', 'Größe "Ω" 💪 \\ /')], logs: [set(1)], symptomLogs: [symptom(2)],
    exerciseClearances: [clearance('c')], assignments: { 0: 'w1', 1: null }, activeSets: { 'w1|0': 2 }, exerciseStepsKg: { 'w1|1': 1.25 },
    metrics: [{ date: '2026-12-01', weight: 80.1 }], progressionStepKg: 2.5, strengthJourneyStartDate: '2026-11-01',
    exerciseEquivalences: [{ id: 'l', from: { templateId: 'w1', exerciseIndex: 0 }, to: { templateId: 'w2', exerciseIndex: 1 },
      approvedDate: '2026-11-01' }] }));
  const pc = device(server), both = [phone, pc];
  for (const d of both) { await d.engine.connect(); assert.equal((await d.engine.sync()).status, 'done'); }
  equal(phone, pc);
  assert.equal(new Set([...splitRecords(pc.state).values()].map(r => r.kind)).size, 10, 'all ten record types arrive');
  const sync = async d => {
    const result = await d.engine.sync();
    if (result.status === 'missing') await d.engine.sync({ confirmed: result.missing.map(m => m.name) });
    assert.deepEqual(result.problems ?? [], []);
  };
  const settle = async d => {
    for (const c of (await d.engine.status()).conflicts) { asked++; await d.engine.settle(c, random(2) ? c.local : c.server); }
  };
  for (let step = 0; step < 250; step++) {
    const d = both[random(2)], date = `2026-12-0${1 + random(3)}`, number = 1 + random(3), s = d.state;
    if (random(4) === 0) {
      d.step = () => { if (random(15) === 0) { lost++; throw new Killed(); } };
      await sync(d).catch(error => { if (!(error instanceof Killed)) throw error; });
      d.step = () => {};
      d.engine = d.open();
      if (random(2)) await settle(d);
      continue;
    }
    const at = s.logs.findIndex(l => l.date === date && l.set === number && l.templateId === 'w1');
    if (at >= 0 && random(3) === 0) s.logs.splice(at, 1);
    else if (at >= 0) s.logs[at].reps = 5 + random(6);
    else s.logs.push(set(number, { date, reps: 5 + random(6), kg: 20 + random(9) / 8 }));
    s.assignments[random(7)] = random(2) ? 'w1' : null;
    s.metrics = [...s.metrics.filter(m => m.date !== date), { date, weight: 80 + random(30) / 10 }];
    d.state = s;
  }
  for (let round = 0; round < 4; round++) for (const d of both) { await sync(d); await settle(d); await sync(d); }
  for (const d of both) assert.deepEqual((await d.engine.status()).conflicts, []);
  equal(phone, pc);
  assert.ok(asked > 10 && lost > 10, `${asked} conflicts and ${lost} interruptions were tried`);
});

test('the engine explains a second account, a signed-out session and a replaced server', async () => {
  const using = who => device(syncServer({ url: API_URL, key: PUBLISHABLE_KEY, token: async () => who }), start({ logs: [set(1)] }));
  await assert.rejects(using(second.token).engine.connect(), { code: 'refused' });
  await assert.rejects(using(owner.token.slice(0, -4) + 'AAAA').engine.connect(), { code: 'signin' });
  const d = using(owner.token), before = JSON.stringify(d.state);
  await d.engine.connect();
  await sql('update public.sync_state set copy_id = gen_random_uuid()');
  await assert.rejects(d.engine.sync(), { code: 'replaced' });
  await sql(`update public.sync_state set copy_id = '${copy}', format = 2`);
  await assert.rejects(d.engine.sync(), { code: 'outdated' });
  await sql('update public.sync_state set format = 1');
  assert.equal(JSON.stringify(d.state), before);
});

test('the app signs in, renews its login, syncs with it and signs out', async () => {
  let time = Date.now();
  const store = { kept: null, login: async () => store.kept, saveLogin: async login => { store.kept = login; } };
  const login = syncLogin({ url: API_URL, key: PUBLISHABLE_KEY, store, now: () => time });
  await assert.rejects(login.signIn(owner.email, 'wrong'), { code: 'signin' });
  await assert.rejects(login.signIn('nobody@example.test', password), { code: 'signin' });
  assert.equal(await login.token(), null);
  await login.signIn(owner.email, password);
  const first = store.kept, server = syncServer({ url: API_URL, key: PUBLISHABLE_KEY, token: login.token });
  assert.equal((await server.state()).copy, copy);
  time = first.until;
  await server.state();
  assert.notEqual(store.kept.refresh, first.refresh);
  await login.signOut();
  time = store.kept.until;
  await assert.rejects(server.state(), { code: 'signin' });
});

test('five years of sets upload and download', async () => {
  await sql('delete from public.records');
  const logs = Array.from({ length: 16000 }, (_, i) => set(1 + i % 3, { exerciseIndex: Math.floor(i / 3) % 2,
    date: new Date(Date.UTC(2000, 0, 1 + Math.floor(i / 6))).toISOString().slice(0, 10) }));
  const all = [...splitRecords(start({ logs })).keys()].map(JSON.parse), values = [...splitRecords(start({ logs })).values()].map(r => r.value);
  const items = all.map((key, i) => ({ key, value: values[i], expected: 0 })), started = performance.now();
  for (let i = 0; i < items.length; i += 500) assert.ok((await saved(owner, items.slice(i, i + 500))).every(r => r.version === 1));
  const uploaded = performance.now();
  let cursor = 0, got = 0;
  for (let page; !page || page.length;) { page = await rows(owner, `&change=gt.${cursor}`); got += page.length; cursor = page.at(-1)?.change ?? cursor; }
  assert.equal(got, items.length);
  console.log(`# ${got} records: ${Math.round(uploaded - started)} ms up, ${Math.round(performance.now() - uploaded)} ms down`);
});
