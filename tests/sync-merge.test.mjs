import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { emptyState } from '../preview-v101/core.js';
import { markAccepted, mergeSync, newMemory, settleConflict, splitRecords } from '../preview-v101/sync-merge.js';
import { clearance, equal, pair, set, start, symptom, sync, workout } from './support/sync-devices.mjs';

test('an empty device receives everything, and reminders stay local', () => {
  const { phone, pc } = pair({ logs: [set(1), set(2)], assignments: { 0: 'w1', 1: null }, activeSets: { 'w1|0': 2 }, exerciseStepsKg: { 'w1|1': 1.25 },
    metrics: [{ date: '2026-12-01', weight: 80 }], symptomLogs: [symptom(2)], exerciseClearances: [clearance('c1')], progressionStepKg: 2,
    exerciseEquivalences: [{ id: 'l', from: { templateId: 'w1', exerciseIndex: 0 }, to: { templateId: 'w1', exerciseIndex: 1 },
      approvedDate: '2026-11-01' }], strengthJourneyStartDate: '2026-11-01', reminder: { hour: 6, minute: 0, lead: 0 } });
  equal(phone, pc);
  assert.deepEqual(new Set([...splitRecords(phone.state).values()].map(r => r.kind)).size, 10);
  assert.equal(pc.state.reminder.hour, 18);
});

test('three sets saved offline arrive once, with a schedule change from the other device', () => {
  const { server, phone, pc } = pair({});
  phone.state = { ...phone.state, logs: [set(1), set(2), set(3)] };
  pc.state = { ...pc.state, assignments: { 2: 'w1' } };
  sync(pc, server); sync(phone, server); sync(pc, server);
  equal(phone, pc);
  assert.equal(pc.state.logs.length, 3);
  assert.equal(phone.state.assignments[2], 'w1');
});

test('the same set logged alike on both devices is one set, with no question', () => {
  const { server, phone, pc } = pair({}, (a, b) => { for (const d of [a, b]) d.state = { ...d.state, logs: [set(1)] }; });
  sync(phone, server); sync(pc, server); sync(phone, server);
  equal(phone, pc);
  assert.equal(pc.conflicts.length, 0);
  assert.equal(pc.state.logs[0].id, phone.state.logs[0].id);
});

test('two corrections of one set ask once, keep both values, and settle on either device', () => {
  for (const choice of ['local', 'server', 'typed']) {
    const { server, phone, pc } = pair({ logs: [set(1, { reps: 9 })] }, (a, b) => {
      a.state = { ...a.state, logs: [{ ...a.state.logs[0], reps: 11 }] };
      b.state = { ...b.state, logs: [{ ...b.state.logs[0], reps: 10 }, set(2)] };
    });
    sync(phone, server); sync(pc, server); sync(pc, server); // Asking does not depend on receiving it again.
    assert.deepEqual(pc.conflicts.map(c => [c.original.reps, c.local.reps, c.server.reps]), [[9, 10, 11]]);
    assert.equal(pc.state.logs[0].reps, 10, 'the value on screen does not change by itself');
    sync(phone, server);
    assert.equal(phone.state.logs.length, 2, 'other records keep syncing');
    const [conflict] = pc.conflicts, value = choice === 'typed' ? { ...conflict.local, reps: 12 } : conflict[choice];
    Object.assign(pc, settleConflict(pc.state, pc.memory, conflict.name, value));
    sync(pc, server); sync(phone, server);
    equal(phone, pc);
    assert.equal(phone.state.logs[0].reps, { local: 10, server: 11, typed: 12 }[choice]);
    assert.throws(() => settleConflict(pc.state, pc.memory, conflict.name, value), /already settled/);
  }
});

test('an undone set disappears, can be logged again, and never overrules a correction', () => {
  const { server, phone, pc } = pair({ logs: [set(1), set(2)] });
  const undo = d => { d.state = { ...d.state, logs: d.state.logs.filter(l => l.set !== 2) }; };
  undo(phone); sync(phone, server); sync(pc, server);
  assert.equal(pc.state.logs.length, 1);
  phone.state = { ...phone.state, logs: [...phone.state.logs, set(2, { kg: 25 })] };
  sync(phone, server); sync(pc, server);
  equal(phone, pc);
  undo(phone);
  pc.state = { ...pc.state, logs: pc.state.logs.map(l => l.set === 2 ? { ...l, kg: 30 } : l) };
  sync(phone, server); sync(pc, server);
  assert.deepEqual(pc.conflicts.map(c => [c.local.kg, c.server]), [[30, null]]);
  Object.assign(pc, settleConflict(pc.state, pc.memory, pc.conflicts[0].name, pc.conflicts[0].local));
  sync(pc, server); sync(phone, server);
  equal(phone, pc);
  assert.equal(phone.state.logs[1].kg, 30);
});

test('many missing records stop the sync until the owner agrees to exactly those', () => {
  const logs = [1, 2, 3].flatMap(n => [set(n), set(n, { date: '2026-12-02' })]);
  for (const damage of [{ logs: logs.slice(0, 2) }, { logs: [] }, { templates: [], logs: [] }]) {
    const { server, phone, pc } = pair({ logs });
    phone.state = { ...phone.state, ...damage };
    const { stopped } = sync(phone, server);
    assert.equal(stopped.length, 7 - (damage.templates ?? [1]).length - (damage.logs?.length ?? 0));
    sync(pc, server);
    assert.equal(pc.state.logs.length, 6, 'nothing was removed elsewhere');
    assert.ok(sync(phone, server, { confirmed: stopped.slice(1).map(m => m.name) }).stopped, 'one unconfirmed record still stops it');
    sync(phone, server, { confirmed: stopped.map(m => m.name) }); sync(pc, server, {});
    equal(phone, pc);
  }
  const { server, phone } = pair({ logs });
  phone.state = { ...phone.state, logs: phone.state.logs.slice(3) };
  assert.equal(sync(phone, server).stopped, undefined, 'three undone sets are ordinary');
});

test('one missing workout stops the sync, because the app has no way to remove one', () => {
  const { server, phone, pc } = pair({ templates: [workout('w1'), workout('w2')], logs: [set(1)] });
  phone.state = { ...phone.state, templates: phone.state.templates.slice(0, 1) };
  assert.deepEqual(sync(phone, server).stopped.map(m => m.kind), ['workout']);
  sync(pc, server);
  assert.equal(pc.state.templates.length, 2);
});

test('an empty, older or unreadable server never changes local records', () => {
  const { phone } = pair({ logs: [set(1)] });
  assert.equal(mergeSync(phone.state, phone.memory, []).push.length, 0);
  const [name, entry] = [...phone.memory.synced].find(([, e]) => e.kind === 'set'), item = { name, ...entry };
  assert.throws(() => mergeSync(phone.state, phone.memory, [{ ...item, value: { ...item.value, reps: 5 } }]), /older records/);
  for (const bad of [null, { ...item, version: 0 }, { ...item, kind: 'food' }, { ...item, value: { ...item.value, set: 2 } }, { ...item, value: 3 }])
    assert.throws(() => mergeSync(phone.state, phone.memory, [bad]), /cannot be read/);
});

test('a setting from the server can only be one of the two synced settings', () => {
  const { phone } = pair({ logs: [set(1)] });
  for (const key of ['logs', 'templates', 'reminder', 'version', 'symptomLogs']) for (const value of [{ key, value: [] }, null])
    assert.throws(() => mergeSync(phone.state, phone.memory, [{ name: JSON.stringify(['setting', key]), kind: 'setting', value, version: 1 }]),
      /cannot be read/, key);
  const name = JSON.stringify(['setting', 'progressionStepKg']), item = { name, kind: 'setting', version: 1 };
  assert.throws(() => mergeSync(phone.state, phone.memory, [{ ...item, value: { key: 'progressionStepKg' } }]), /cannot be read/);
  assert.equal(mergeSync(phone.state, phone.memory, [{ ...item, value: { key: 'progressionStepKg', value: 2 } }]).state.progressionStepKg, 2);
});

test('a record from the server has exactly one name, so it cannot change another record', () => {
  const { phone } = pair({ assignments: { 0: 'w1' }, activeSets: { 'w1|0': 2 } });
  for (const [kind, key, value] of [['schedule', 0, null], ['schedule', 0, { key: 0, value: null }], ['schedule', ['0'], null],
    ['active', ['w1|0'], null]])
    assert.throws(() => mergeSync(phone.state, phone.memory, [{ name: JSON.stringify([kind, key]), kind, value, version: 1 }]), /cannot be read/);
  for (const name of ['["schedule","0","x"]', '["schedule", "0"]', '["active","w1|0","x"]'])
    assert.throws(() => mergeSync(phone.state, phone.memory, [{ name, kind: JSON.parse(name)[0], value: null, version: 1 }]), /cannot be read/);
});

test('a received record that breaks a rule is held with the reason, and the rest are saved', () => {
  const { server, phone, pc } = pair({}, (a, b) => {
    a.state = { ...a.state, exerciseClearances: [clearance('phone')], logs: [set(1)] };
    b.state = { ...b.state, exerciseClearances: [clearance('pc')] };
  });
  sync(phone, server); sync(pc, server);
  assert.equal(pc.state.logs.length, 1);
  assert.deepEqual(pc.conflicts.map(c => [c.kind, c.local, c.server.id]), [['clearance', null, 'phone']]);
  assert.match(pc.conflicts[0].reason, /only one unrevoked clearance/);
  pc.state = { ...pc.state, exerciseClearances: [clearance('pc', { revokedDate: '2026-12-02' })] };
  sync(pc, server); sync(phone, server);
  equal(phone, pc);
  assert.deepEqual([phone.conflicts, pc.conflicts], [[], []]);
});

test('a set waits for its workout, so no device receives one without the other', () => {
  const { server, phone, pc } = pair({}, (a, b) => {
    a.state = { ...a.state, templates: [workout('w1', 'Phone name')] };
    b.state = { ...b.state, templates: [workout('w1', 'PC name', 4)], logs: [set(4)] };
  });
  sync(phone, server);
  const result = sync(pc, server);
  assert.deepEqual([result.push.length, result.waiting.map(w => w.kind), pc.conflicts.map(c => c.kind)], [0, ['set'], ['workout']]);
  Object.assign(pc, settleConflict(pc.state, pc.memory, pc.conflicts[0].name, pc.conflicts[0].local));
  sync(pc, server); sync(phone, server);
  equal(phone, pc);
  assert.equal(phone.state.logs[0].set, 4);
});

test('five years of sets merge in one pass', () => {
  const logs = Array.from({ length: 16640 }, (_, i) => set(1 + i % 4 % 3, { exerciseIndex: i % 2,
    date: new Date(Date.UTC(2000, 0, 1 + (i >> 1))).toISOString().slice(0, 10) }));
  const state = start({ logs }), first = mergeSync(state, newMemory());
  const memory = markAccepted(first.memory, first.push.map(p => ({ ...p, version: 1 })));
  const second = mergeSync(state, memory);
  assert.equal(second.push.length, 16640);
  const joined = mergeSync(emptyState(), newMemory(), [...first.push, ...second.push].map(p => ({ ...p, version: 1 })));
  assert.equal(joined.state.logs.length, 16640);
});

test('the merge cannot store or send anything, and the app does not load it yet', () => {
  const read = name => readFileSync(new URL('../preview-v101/' + name, import.meta.url), 'utf8');
  assert.doesNotMatch(read('sync-merge.js'), /localStorage|indexedDB|fetch\(|document\.|window\.|Date\.now|Math\.random/);
  for (const file of ['app.js', 'actions.js', 'index.html', 'sw.js']) assert.ok(!read(file).includes('sync-merge'), file);
});
