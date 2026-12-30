import assert from 'node:assert/strict';
import test from 'node:test';
import { addWorkouts, emptyState, validateBackup } from '../preview-v101/core.js';
import { requiresPtReview } from '../preview-v101/exercise-clearance.js';
import { repeatLastSessionSet } from '../preview-v101/quick-repeat.js';
import { recommendNextExercise } from '../preview-v101/strength-journey.js';
import { SYNC_MARK } from '../preview-v101/sync-store.js';
import { createSync } from '../preview-v101/sync-ui.js';
import { lastSavedSet, removeSets, savedSetChanges, undoSavedSet, untickedSets } from '../preview-v101/undo-set.js';
import { weekAnswer, weekSummary } from '../preview-v101/week-summary.js';
import { device, fakeServer } from './support/sync-engine.mjs';
import { set, start, symptom } from './support/sync-devices.mjs';

const exercise = name => ({ name, muscle: 'Quads', sets: 1, min: 8, max: 12, rest: 90 });
const row = (date, more) => ({ id: 'set-' + date, date, templateId: 't', exerciseIndex: 0, exerciseName: 'Squat', muscle: 'Quads', set: 1,
  kg: 20, reps: 10, rpe: 7, rest: 90, notes: '', tempo: '', technique: 'controlled', ...more });
const plan = (workout, lift, logs = []) => ({ ...emptyState(), assignments: { 0: 't' }, logs,
  templates: [{ id: 't', name: workout, day: 0, exercises: [exercise(lift)] }] });

test('[PT] and [PT Review] protect the same way, in a workout or an exercise name', () => {
  const ready = (workout, lift) => ({ ...plan(workout, lift, [row('2026-12-21')]), metrics: [{ date: '2026-12-28', recovery: 4 }],
    symptomLogs: ['before', 'after', 'next_day'].map(timepoint => symptom(0, { date: '2026-12-21', timepoint })) });
  const status = state => recommendNextExercise(state, { templateId: 't', exerciseIndex: 0, date: '2026-12-28' }).status;
  assert.equal(status(ready('Legs', 'Squat')), 'rep');
  for (const [workout, lift] of [['Legs [PT Review]', 'Squat'], ['Legs [PT]', 'Squat'], ['Legs [pt review]', 'Squat'], ['Legs', 'Squat [PT]'],
    ['Legs', 'Squat [PT Review]'], ['Legs', 'Squat [pt review]']]) {
    const state = ready(workout, lift), [template] = state.templates, label = workout + ' / ' + lift;
    assert.equal(status(state), 'pt-review', label);
    assert.equal(requiresPtReview(template, template.exercises[0]), true, label);
    assert.equal(weekAnswer(weekSummary(state, '2026-12-28', '2026-12-28')), 'All planned sets are marked [PT Review].', label);
    const two = structuredClone(state);
    two.templates[0].exercises[0].sets = 2;
    assert.equal(repeatLastSessionSet(two, { date: '2026-12-21', templateId: 't', exerciseIndex: 0, set: 2 }), null, label);
  }
  assert.equal(requiresPtReview({ name: 'Upper PT' }, exercise('Press (PT)')), false);
});

test('a workout labelled [PT] is not put on the schedule by itself', () => {
  const add = name => addWorkouts(emptyState(), [{ name, day: 0, exercises: [exercise('Squat')] }], true, () => 'new').state.assignments;
  assert.deepEqual(add('Legs'), { 0: 'new' });
  assert.deepEqual([add('Legs [PT]'), add('Legs [PT Review]')], [{}, {}]);
});

test('removing or undoing one set never touches another set with the same ID', () => {
  const state = plan('Upper', 'Curl', [row('2026-12-26', { id: 'third' }), row('2026-12-27', { id: 'twin' }), row('2026-12-28', { id: 'twin' })]);
  validateBackup(state); // Such a backup is still accepted, so no older backup is refused.
  const gone = untickedSets(state, { date: '2026-12-28', templateId: 't', exerciseIndex: 0 }, [false]);
  assert.deepEqual(removeSets(state, gone).logs.map(l => l.date), ['2026-12-26', '2026-12-27']);
  const last = lastSavedSet(state, [], { date: '2026-12-28', templateId: 't' });
  assert.deepEqual(undoSavedSet(state, last).logs.map(l => l.date), ['2026-12-26', '2026-12-27']);
  const edited = structuredClone(state);
  edited.logs[2].kg = 25;
  const changes = savedSetChanges(state, edited);
  assert.deepEqual(changes.map(c => [c.after.date, c.before.kg, c.after.kg]), [['2026-12-28', 20, 25]]);
  assert.deepEqual(lastSavedSet(edited, changes, { date: '2026-12-28', templateId: 't' }), changes[0]);
  assert.deepEqual(undoSavedSet(edited, changes[0]).logs, state.logs);
});

test('a sync conflict found or settled in one window reaches the others at once', async t => {
  const clicks = [], target = () => ({ hidden: false, addEventListener: (type, call) => { if (type === 'click') clicks.push(call); } }), before = [globalThis.document, globalThis.window];
  [globalThis.document, globalThis.window] = [target(), target()];
  t.after(() => { [globalThis.document, globalThis.window] = before; });
  const until = async (check, label) => {
    for (let n = 0; n < 200 && !check(); n++) await new Promise(done => setTimeout(done, 5));
    assert.ok(check(), label);
  };
  const server = fakeServer(), phone = device(server, start({ logs: [set(1)] })), pc = device(server);
  for (const d of [phone, pc]) { await d.engine.connect(); await d.engine.sync(); }
  pc.storage.setItem(SYNC_MARK, '1');
  // Both windows of the PC share its sync notes. The network is off, so only what one tells the other can arrive.
  let asked = 0;
  const store = { ...pc.store, login: async () => ({ access: 'x', refresh: 'y', until: Date.now() + 1e9 }), saveLogin: async () => {} };
  const open = () => createSync({ config: { url: 'http://127.0.0.1', key: 'k' }, onSaved() {}, changed() {}, message() {}, confirm: () => true,
    storage: pc.storage, store, locks: { request: (name, options, work) => work() }, fetch: async () => { asked++; throw Error('offline'); }, after: 1e6 });
  const first = open(), second = open();
  await until(() => [first, second].every(w => w.info.known && !w.info.busy), 'both open');
  const note = (d, functionChange) => { d.state = { ...d.state, symptomLogs: [symptom(0, { date: '2026-12-28', functionChange })] }; };
  note(phone, 'new_weakness');
  await phone.engine.sync();
  note(pc, 'none');
  const { conflicts: [conflict] } = await pc.engine.sync();
  const syncNow = () => clicks[0]({ target: { closest: () => ({ dataset: { sync: 'now' } }) } }); // The button in the first window only.
  assert.equal(second.info.conflicts.length, 0);
  syncNow();
  await until(() => first.info.conflicts.length === 1 && !first.info.busy, 'the first window knows');
  const calls = asked;
  await until(() => second.info.conflicts.length === 1, 'the second window knows');
  assert.equal(asked, calls, 'being told uses no network');
  await pc.engine.settle(conflict, conflict.server);
  syncNow();
  await until(() => second.info.conflicts.length === 0, 'and knows when it is settled');
});
