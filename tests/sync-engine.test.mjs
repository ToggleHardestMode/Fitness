import assert from 'node:assert/strict';
import test from 'node:test';
import { STORAGE_KEY, emptyState } from '../preview-v101/core.js';
import { removeSets } from '../preview-v101/undo-set.js';
import { localRecords } from '../preview-v101/sync-engine.js';
import { SyncError, syncServer } from '../preview-v101/sync-server.js';
import { clearance, equal, set, start, symptom, workout } from './support/sync-devices.mjs';
import { Killed, device, fakeServer } from './support/sync-engine.mjs';

const code = expected => error => error instanceof SyncError && error.code === expected;
const pair = async (state, server = fakeServer()) => {
  const phone = device(server, start(state)), pc = device(server);
  for (const d of [phone, pc]) { await d.engine.connect(); assert.equal((await d.engine.sync()).status, 'done'); }
  equal(phone, pc);
  return { server, phone, pc };
};
const edit = (d, change) => { const next = d.state; change(next); d.state = next; };

test('off by default: nothing is sent, received or saved until this device is connected', async () => {
  const server = fakeServer(), d = device(server, start({ logs: [set(1)] })), before = d.storage.getItem(STORAGE_KEY);
  d.step = name => assert.fail(name);
  assert.deepEqual([await d.engine.sync(), await d.engine.status()], [{ status: 'off' }, { connected: false }]);
  assert.equal(d.storage.getItem(STORAGE_KEY), before);
});

test('thirty sets saved offline arrive exactly once, and the first full sync is noted', async () => {
  const { server, phone, pc } = await pair({ templates: [workout('w1', 'Synthetic', 10)] });
  phone.step = name => { if (name === 'before server state') throw new SyncError('offline', 'made up'); };
  for (let n = 0; n < 30; n++) {
    edit(phone, s => s.logs.push(set(1 + n % 10, { date: `2026-12-0${1 + Math.floor(n / 10)}` })));
    await assert.rejects(phone.engine.sync(), code('offline'));
  }
  phone.step = () => {};
  assert.equal((await phone.engine.sync()).sent, 30);
  assert.equal((await pc.engine.sync()).received, 30);
  equal(phone, pc);
  const joining = device(server);
  await joining.engine.connect();
  assert.equal((await joining.engine.status()).lastSync, null);
  await joining.engine.sync();
  assert.match((await joining.engine.status()).lastSync, /^\d{4}-/);
});

test('closing the app at any step loses nothing and repeats nothing', async () => {
  const names = new Set();
  let finished = false;
  for (let kill = 1; !finished; kill++) {
    const { phone, pc } = await pair({ logs: [set(1), set(2)], assignments: { 0: 'w1' } });
    edit(pc, s => { s.logs[0].reps = 12; s.logs.push(set(3)); s.templates.push(workout('w2')); s.logs.push(set(1, { templateId: 'w2' })); });
    await pc.engine.sync();
    edit(phone, s => { s.logs.splice(1, 1); s.logs.push(set(1, { exerciseIndex: 1, exerciseName: 'Row' })); s.assignments[1] = 'w1'; });
    let count = 0;
    phone.step = name => { if (++count === kill) { names.add(name); throw new Killed(name); } };
    finished = await phone.engine.sync().then(() => true, error => { assert.ok(error instanceof Killed, error.stack); return false; });
    phone.step = () => {};
    phone.engine = phone.open();
    for (const d of [phone, pc, phone]) { const r = await d.engine.sync(); assert.deepEqual([r.status, r.conflicts], ['done', []]); }
    equal(phone, pc);
    assert.deepEqual(pc.state.logs.map(l => [l.templateId, l.exerciseIndex, l.set, l.reps].join()).sort(),
      ['w1,0,1,12', 'w1,0,3,10', 'w1,1,1,10', 'w2,0,1,10']);
  }
  assert.deepEqual([...names].sort(), ['after notes save', 'after records save', 'after server save', 'after server since', 'after server state',
    'before notes save', 'before server save', 'before server since', 'before server state']);
});

test('a set saved or corrected while a sync is running is kept and sent', async () => {
  for (const moment of ['before server since', 'after server since', 'before notes save', 'before server save', 'after server save', 'after notes save']) {
    const { phone, pc } = await pair({ logs: [set(1)] });
    edit(pc, s => { s.assignments[3] = 'w1'; });
    await pc.engine.sync();
    edit(phone, s => { s.logs[0].reps = 11; });
    let done = false;
    phone.step = name => { if (name === moment && !done) { done = true; edit(phone, s => { s.logs[0].reps = 12; s.logs.push(set(2)); }); } };
    await phone.engine.sync();
    assert.ok(done, moment);
    await phone.engine.sync(); await pc.engine.sync();
    equal(phone, pc);
    assert.deepEqual([pc.state.logs.map(l => l.reps), phone.state.assignments[3]], [[12, 10], 'w1'], moment);
  }
});

test('a change the other device saves while this one is sending is still received', async () => {
  for (const moment of ['after server since', 'before server save', 'after server save']) {
    const { phone, pc } = await pair({ logs: [set(1)] });
    edit(phone, s => s.logs.push(set(2)));
    edit(pc, s => { s.assignments[4] = 'w1'; });
    let done = false;
    phone.step = async name => { if (name === moment && !done) { done = true; await pc.engine.sync(); } };
    await phone.engine.sync();
    phone.step = () => {};
    await phone.engine.sync(); await pc.engine.sync();
    equal(phone, pc);
    assert.deepEqual([phone.state.assignments[4], pc.state.logs.length], ['w1', 2], moment);
  }
});

test('joining again brings missing records back and still asks about differences', async () => {
  const { phone, pc } = await pair({ logs: [set(1), set(2), set(3), set(1, { exerciseIndex: 1, exerciseName: 'Row' })] });
  edit(phone, s => { s.logs = [{ ...s.logs[0], reps: 5 }]; });
  edit(pc, s => { s.logs[1].reps = 7; });
  await pc.engine.sync();
  await phone.engine.rejoin();
  assert.equal((await phone.engine.status()).lastSync, null);
  const result = await phone.engine.sync();
  assert.deepEqual([result.status, phone.state.logs.length, result.conflicts.map(c => c.local.reps)], ['done', 4, [5]]);
  await phone.engine.settle(result.conflicts[0], result.conflicts[0].local);
  await phone.engine.sync(); await pc.engine.sync();
  equal(phone, pc);
  assert.deepEqual(pc.state.logs.map(l => l.reps).sort(), [10, 10, 5, 7]);
});

test('two windows take turns, and disconnecting waits for a running sync', async () => {
  const { phone, pc } = await pair({ logs: [set(1)] });
  edit(phone, s => s.logs.push(set(2)));
  let running = 0;
  phone.step = async name => {
    if (name === 'before server state') assert.equal(++running, 1);
    await new Promise(resolve => setTimeout(resolve, 1));
    if (name === 'after notes save') running = 0;
  };
  const other = phone.open(), all = await Promise.all([phone.engine.sync(), other.sync(), phone.engine.disconnect(), other.sync()]);
  assert.deepEqual([all[0].sent, all[1].sent, all[3].status], [1, 0, 'off']);
  phone.step = () => {};
  await pc.engine.sync();
  equal(phone, pc);
  await phone.engine.connect(); // The same records again: nothing doubles and nothing is asked.
  const again = await phone.engine.sync();
  assert.deepEqual([again.sent, again.conflicts], [0, []]);
  equal(phone, pc);
});

test('a conflict stays until it is settled, and an outdated choice settles nothing', async () => {
  const { phone, pc } = await pair({ logs: [set(1)], symptomLogs: [symptom(1)], exerciseClearances: [clearance('c')] });
  edit(phone, s => { s.logs[0].reps = 11; }); edit(pc, s => { s.logs[0].reps = 12; });
  await phone.engine.sync(); await pc.engine.sync();
  pc.engine = pc.open();
  const [shown] = (await pc.engine.status()).conflicts;
  assert.deepEqual([shown.local.reps, shown.server.reps], [12, 11]);
  edit(phone, s => { s.logs[0].reps = 13; });
  await phone.engine.sync(); await pc.engine.sync();
  await assert.rejects(pc.engine.settle(shown, shown.server), code('changed'));
  const [now] = (await pc.engine.status()).conflicts;
  await pc.engine.settle(now, now.server);
  assert.deepEqual((await pc.engine.status()).conflicts, []);
  await pc.engine.sync(); await phone.engine.sync();
  equal(phone, pc);
  assert.equal(pc.state.logs[0].reps, 13);
});

test('missing records stop the sync, and cleared storage never empties the other device', async () => {
  const { phone, pc } = await pair({ logs: [1, 2, 3].flatMap(n => [set(n), set(n, { date: '2026-12-02' })]) });
  phone.storage.removeItem(STORAGE_KEY);
  const result = await phone.engine.sync();
  assert.deepEqual([result.status, result.missing.length], ['missing', 7]);
  assert.equal((await phone.engine.status()).missing.length, 7);
  await pc.engine.sync();
  assert.equal(pc.state.logs.length, 6);
  await phone.engine.disconnect(); await phone.engine.connect(); await phone.engine.sync(); // Joining again brings them back.
  equal(phone, pc);
  edit(phone, s => { s.logs = s.logs.slice(4); });
  const { missing } = await phone.engine.sync();
  assert.equal((await phone.engine.sync({ confirmed: missing.map(m => m.name) })).status, 'done');
  await pc.engine.sync();
  equal(phone, pc);
});

test('a replaced, older, newer-format or unreadable server changes nothing', async () => {
  const { server, phone } = await pair({ logs: [set(1)] });
  edit(phone, s => s.logs.push(set(2)));
  const before = phone.storage.getItem(STORAGE_KEY), own = { ...server.own }, rows = new Map(server.rows);
  for (const [change, expected] of [[{ copy: 'other' }, 'replaced'], [{ change: 1 }, 'replaced'], [{ format: 2 }, 'outdated']]) {
    Object.assign(server.own, own, change);
    await assert.rejects(phone.engine.sync(), code(expected));
  }
  Object.assign(server.own, own, { change: own.change + 1 });
  server.rows.set('bad', { name: 'bad', kind: 'set', value: {}, version: 1, change: own.change + 1 });
  await assert.rejects(phone.engine.sync(), code('unreadable'));
  assert.deepEqual([phone.storage.getItem(STORAGE_KEY), server.rows.size], [before, rows.size + 1]);
  server.rows.delete('bad');
  assert.equal((await phone.engine.sync()).sent, 1);
});

test('unreadable or full storage on this device stops the sync before anything is sent', async () => {
  const { server, phone, pc } = await pair({ logs: [set(1)] });
  edit(pc, s => s.logs.push(set(2))); await pc.engine.sync();
  edit(phone, s => { s.logs[0].reps = 5; });
  const text = phone.storage.getItem(STORAGE_KEY), change = server.own.change, { setItem } = phone.storage;
  phone.storage.setItem = () => { throw Error('QuotaExceededError'); };
  await assert.rejects(phone.engine.sync(), code('full'));
  phone.storage.setItem = setItem;
  phone.storage.setItem(STORAGE_KEY, '{');
  await assert.rejects(phone.engine.sync(), code('unreadable'));
  assert.deepEqual([phone.storage.getItem(STORAGE_KEY), server.own.change], ['{', change]);
  phone.storage.setItem(STORAGE_KEY, text);
  await phone.engine.sync(); await pc.engine.sync();
  equal(phone, pc);
});

test('records another window saved in between are never overwritten', () => {
  const { storage, state } = device(fakeServer(), start({ logs: [set(1)] })), records = localRecords(storage), { text } = records.read();
  storage.setItem(STORAGE_KEY, JSON.stringify({ ...state, logs: [set(1), set(2)] }));
  assert.throws(() => records.save({ ...state, logs: [] }, text), code('changed'));
  assert.equal(records.read().state.logs.length, 2);
});

test('a record the server cannot hold is reported, and the rest still sync', async () => {
  const { phone, pc } = await pair({});
  const notes = ['half \ud83d', 'nul \0', 'refuse me', 'whole \u{1f4aa} and a typed \\u0000 and \\ud83d'];
  edit(phone, s => { s.logs = notes.map((note, i) => set(1, { date: `2026-12-0${i + 1}`, notes: note })); });
  const result = await phone.engine.sync();
  assert.deepEqual([result.status, result.sent, result.problems.map(p => p.reason)], ['done', 1, ['text', 'text', 'refused']]);
  await pc.engine.sync();
  assert.deepEqual(pc.state.logs.map(l => l.notes), [notes[3]]);
  assert.equal(phone.state.logs.length, 4);
});

test('large first uploads are sent in parts, workouts before their sets, and are not received back', async () => {
  const server = fakeServer(), sizes = [], { save } = server;
  server.save = (copy, format, items) => { sizes.push(items.length); return save(copy, format, items); };
  const logs = Array.from({ length: 1200 }, (_, i) => set(1 + i % 3, { date: new Date(Date.UTC(2020, 0, 1 + Math.floor(i / 3))).toISOString().slice(0, 10) }));
  const phone = device(server, start({ logs }));
  await phone.engine.connect();
  assert.deepEqual([(await phone.engine.sync()).sent, sizes], [1201, [1, 500, 500, 200]]);
  assert.equal((await phone.store.load()).link.cursor, 1201);
});

test('150 random histories with closed apps and lost replies end the same on both devices', async () => {
  for (let run = 1; run <= 150; run++) {
    let seed = run * 7919;
    const random = n => (seed = seed * 48271 % 2147483647) % n, server = fakeServer();
    const both = [device(server, start({ logs: [set(1)] })), device(server)];
    for (const d of both) { await d.engine.connect(); await d.engine.sync(); }
    const sync = async d => {
      const result = await d.engine.sync();
      if (result.status === 'missing') await d.engine.sync({ confirmed: result.missing.map(m => m.name) });
      for (const c of (await d.engine.status()).conflicts) await d.engine.settle(c, random(2) ? c.local : c.server);
    };
    for (let i = 0; i < 25; i++) {
      const d = both[random(2)], date = `2026-12-0${1 + random(2)}`, number = 1 + random(3);
      if (random(3)) edit(d, s => {
        const at = s.logs.findIndex(l => l.date === date && l.set === number);
        if (at < 0) s.logs.push(set(number, { date, reps: 1 + random(9) })); else if (random(3)) s.logs[at].reps = 1 + random(9); else s.logs.splice(at, 1);
        s.assignments[random(7)] = random(2) ? 'w1' : null;
      });
      else {
        d.step = () => { if (random(9) === 0) throw new Killed(); };
        await sync(d).catch(error => { if (!(error instanceof Killed)) throw error; });
        d.step = () => {};
        d.engine = d.open();
      }
    }
    for (let i = 0; i < 4; i++) for (const d of both) { await sync(d); await sync(d); }
    try { equal(...both); } catch (error) { error.message = `run ${run}: ${error.message}`; throw error; }
  }
});

test('requests carry no record details in the address, and every failure has a plain meaning', async () => {
  const sent = [];
  let reply = { status: 200, body: '[]' };
  const server = syncServer({ url: 'https://sync.example.test', key: 'public-key', token: async () => 'made-up-token',
    fetch: async (url, options) => { sent.push([url, options]); if (reply instanceof Error) throw reply; return new Response(reply.body, { status: reply.status }); } });
  const record = { name: '["set","2026-12-01","w1",0,1]', value: { notes: 'private' }, expected: 0 };
  reply.body = '{"change":1,"results":[{"version":1}]}';
  await server.save('copy-1', 1, [record]);
  reply.body = '[]';
  await server.since(41);
  assert.equal(sent[1][0], 'https://sync.example.test/rest/v1/records?select=key,value,version,change&change=gt.41&order=change&limit=1000');
  for (const [url, options] of sent) {
    assert.doesNotMatch(url, /2026|private|w1|token/);
    assert.deepEqual([options.credentials, options.redirect, options.cache, options.referrerPolicy], ['omit', 'error', 'no-store', 'no-referrer']);
  }
  for (const [status, expected] of [[401, 'signin'], [403, 'refused'], [409, 'replaced'], [400, 'server'], [429, 'server'], [503, 'server']]) {
    reply = { status, body: '{}' };
    await assert.rejects(server.state(), code(expected));
  }
  for (const body of ['', 'null', '{}', '[null]', '[{}]', '[{"copy_id":"a","format":1,"change":-1}]']) {
    reply = { status: 200, body };
    await assert.rejects(server.state(), code('unreadable'), body);
  }
  for (const body of ['{}', '[null]', '[{"key":"set","change":9}]', '[{"key":["set"],"change":3}]']) {
    reply = { status: 200, body };
    await assert.rejects(server.since(5), code('unreadable'), body);
  }
  for (const body of ['{}', '{"change":1,"results":[]}', '{"change":1,"results":[{"version":7}]}', '{"change":1,"results":[{}]}']) {
    reply = { status: 200, body };
    await assert.rejects(server.save('copy-1', 1, [record]), code('unreadable'), body);
  }
  reply = { status: 200, body: '[]' };
  await assert.rejects(server.state(), code('refused'));
  reply = Error('no network');
  await assert.rejects(server.state(), code('offline'));
  await assert.rejects(syncServer({ url: '', key: '', token: async () => null }).state(), code('signin'));
});

test('removing one of two sets that share an ID leaves the other one on both devices', async () => {
  const twin = { id: 'synthetic-twin' };
  const { phone, pc } = await pair({ logs: [set(1, { ...twin, date: '2026-12-27' }), set(1, { ...twin, date: '2026-12-28' })] });
  phone.state = removeSets(phone.state, phone.state.logs.filter(log => log.date === '2026-12-28'));
  await phone.engine.sync();
  await pc.engine.sync();
  equal(phone, pc);
  assert.deepEqual(pc.state.logs.map(log => log.date), ['2026-12-27']);
});
