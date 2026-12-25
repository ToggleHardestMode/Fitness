import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorkouts, emptyState, parseWorkouts, recordSets, validateBackup, weeklyStats } from '../preview-v101/core.js';
import { nextPendingSet } from '../preview-v101/focus-mode.js';
import {
  describeRemoval, describeUndo, lastSavedSet, removeSets, savedSetChanges, undoSavedSet, untickedSets
} from '../preview-v101/undo-set.js';

const date = '2026-10-26';
const csv = 'day,workout,exercise,muscle,sets,rep_min,rep_max,rest_seconds\n' +
  'Mon,Upper,DB Bench Press,Chest,3,8,12,90\nMon,Upper,Side Plank (seconds/side),Core,1,15,30,60';
let counter = 0;

function setup() {
  let state = addWorkouts(emptyState(), parseWorkouts(csv), true).state;
  const history = [];
  const templateId = state.templates[0].id;
  const where = { date, templateId };
  const save = (sets, { exerciseIndex = 0, on = date } = {}) => {
    const entries = state.templates[0].exercises[exerciseIndex].sets;
    const next = validateBackup(recordSets(state, { date: on, templateId, exerciseIndex,
      entries: Array.from({ length: entries }, (_, i) => sets[i + 1]
        ? { rpe: '8', rest: '90', ...sets[i + 1], completed: true } : { completed: false })
    }, () => `log-${++counter}`).state);
    history.push(...savedSetChanges(state, next));
    state = next;
  };
  const undo = () => {
    const target = lastSavedSet(state, history, where);
    state = validateBackup(undoSavedSet(state, target));
    history.splice(history.indexOf(target), history.includes(target) ? 1 : 0);
    return target;
  };
  return { save, undo, history, where, get state() { return state; } };
}
const set = (kg, reps, extra = {}) => ({ kg: String(kg), reps: String(reps), ...extra });

test('undo removes exactly the last saved set and counters follow', () => {
  const app = setup();
  app.save({ 1: set(24, 11) }, { on: '2026-10-19' });
  app.save({ 1: set(24, 11) });
  app.save({ 2: set(24, 10) });
  const kept = structuredClone(app.state.logs.slice(0, 2));
  assert.equal(weeklyStats(app.state, date).data.reduce((n, day) => n + day.sets, 0), 2);
  assert.equal(app.undo().after.set, 2);
  assert.deepEqual(app.state.logs, kept);
  assert.equal(weeklyStats(app.state, date).data.reduce((n, day) => n + day.sets, 0), 1);
  assert.equal(nextPendingSet(app.state.logs, date, app.where.templateId, 0, 3), 1);
});

test('sets saved together are undone one at a time, last set first', () => {
  const app = setup();
  app.save({ 1: set(24, 11), 2: set(24, 10), 3: set(24, 9) });
  assert.deepEqual([app.undo(), app.undo(), app.undo()].map(change => change.after.set), [3, 2, 1]);
  assert.equal(lastSavedSet(app.state, app.history, app.where), null);
});

test('undoing an edit restores the earlier version instead of deleting the set', () => {
  const app = setup();
  app.save({ 1: set(24, 11, { notes: 'steady' }) });
  app.save({ 2: set(24, 10) });
  const original = structuredClone(app.state);
  app.save({ 1: set(42, 11) });
  assert.match(describeUndo(app.state, lastSavedSet(app.state, app.history, app.where)).question,
    /Undo your last edit to set 1 of DB Bench Press.*from 42 kg × 11 reps to 24 kg × 11 reps/);
  app.undo();
  assert.deepEqual(app.state, original);
  assert.equal(app.undo().after.set, 2);
});

test('resaving unchanged sets does not hide the newly added one', () => {
  const app = setup();
  app.save({ 1: set(24, 11) });
  app.save({ 1: set(24, 11), 2: set(24, 10) });
  assert.equal(app.history.length, 2);
  assert.equal(app.undo().after.set, 2);
});

test('after a reload the last set added to this workout and date is offered', () => {
  const app = setup();
  app.save({ 1: set(24, 11) });
  app.save({ 1: set(0, 20) }, { exerciseIndex: 1 });
  app.save({ 1: set(26, 8) }, { on: '2026-11-02' });
  const target = lastSavedSet(app.state, [], app.where);
  assert.equal(target.after.exerciseIndex, 1);
  assert.match(describeUndo(app.state, target).question, /0 kg × 20 seconds per side\) saved for 2026-10-26/);
  assert.equal(lastSavedSet(app.state, [], { ...app.where, date: '2026-10-27' }), null);
});

test('history that no longer matches the record is ignored and cannot be applied', () => {
  const app = setup();
  app.save({ 1: set(24, 11) });
  const stale = app.history[0];
  const restored = structuredClone(app.state);
  restored.logs[0].kg = 30;
  assert.equal(lastSavedSet(restored, app.history, app.where).after.kg, 30);
  assert.throws(() => undoSavedSet(restored, stale), /changed since/);
  assert.equal(restored.logs.length, 1);
});

test('an effort-only edit says that weight and reps stay', () => {
  const app = setup();
  app.save({ 1: set(24, 11) });
  app.save({ 1: set(24, 11, { rpe: '9' }) });
  assert.match(describeUndo(app.state, app.history[1]).question, /24 kg × 11 reps stays/);
});

test('unticked saved sets are named and only those records are removed', () => {
  const app = setup();
  app.save({ 1: set(24, 11) }, { on: '2026-10-19' });
  app.save({ 1: set(24, 11), 2: set(24, 10), 3: set(24, 9) });
  app.save({ 1: set(0, 20) }, { exerciseIndex: 1 });
  const where = { ...app.where, exerciseIndex: 0 };
  const gone = untickedSets(app.state, where, [false, true, false]);
  assert.deepEqual(gone.map(log => log.set), [1, 3]);
  assert.equal(describeRemoval(app.state, gone),
    'You unticked set 1 (24 kg × 11 reps), set 3 (24 kg × 9 reps), already saved for 2026-10-26. Remove them?');
  const next = validateBackup(removeSets(app.state, gone));
  assert.deepEqual(next.logs, app.state.logs.filter(log => !gone.some(row => row.id === log.id)));
  assert.deepEqual(untickedSets(app.state, where, [true, true, true]), []);
});
