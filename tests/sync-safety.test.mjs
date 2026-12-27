import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test, { afterEach } from 'node:test';
import { addOneSet, addSetView, checkAddSet } from '../preview-v101/add-set.js';
import { emptyState, validateBackup } from '../preview-v101/core.js';
import { concerningSymptoms, conditionalTargets } from '../preview-v101/finish-summary.js';
import { finishView } from '../preview-v101/finish-view.js';
import { recommendNextExercise } from '../preview-v101/strength-journey.js';
import { strengthDashboard, strengthNextSession, strengthWorkoutDay } from '../preview-v101/strength-journey-ui.js';
import { muscleWeek } from '../preview-v101/muscle-stats.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { carefulState, nextExercise, setSyncSafety, syncNotes, syncPause } from '../preview-v101/sync-safety.js';
import { weeklyReview } from '../preview-v101/taper-review.js';
import { clearance, set, start, symptom, workout } from './support/sync-devices.mjs';

const DAY = '2026-12-01', NEXT = '2026-12-08', choice = { templateId: 'w1', exerciseIndex: 0, date: NEXT };
const info = more => ({ known: true, connected: true, lastSync: new Date().toISOString(), conflicts: [], missing: [], ...more });
const checks = ['before', 'after', 'next_day'].map(timepoint => symptom(0, { timepoint }));
const sets = [1, 2, 3].map(n => set(n, { technique: 'controlled' }));
const ready = more => validateBackup(start({ assignments: { 1: 'w1' }, logs: sets, symptomLogs: checks,
  metrics: [{ date: NEXT, recovery: 5 }], ...more }));
const dispute = (kind, local, server) => ({ name: 'made up', kind, local, server, reason: null });
const status = state => nextExercise(state, choice).status;
afterEach(() => { setSyncSafety(null); });

test('with sync off, every answer is exactly the normal one', () => {
  const state = ready();
  for (const off of [null, info({ connected: false, lastSync: null })]) {
    setSyncSafety(off);
    assert.equal(carefulState(state), state);
    assert.deepEqual(nextExercise(state, choice), recommendNextExercise(state, choice));
    assert.deepEqual([syncPause(), syncNotes()], [null, []]);
  }
  assert.equal(status(state), 'rep');
});

test('no target and no add-a-set answer until the first full sync, or while records are missing or the state is unknown', () => {
  const state = ready(), helpers = { nice: d => d, today: () => DAY, shellHeading: () => '' }, storage = { getItem: () => null };
  const screens = () => [strengthNextSession(state, choice), strengthWorkoutDay(state, choice), strengthDashboard(state, 0, { today: NEXT }),
    finishView(state, { finishId: 'w1', finishDate: DAY, duck: 'off' }, helpers, storage)];
  const target = /20 kg × 11|11, 11, 11|3 × 11/;
  setSyncSafety(info());
  for (const html of screens()) assert.match(html, target);
  for (const paused of [info({ lastSync: null }), info({ known: false, connected: false }), info({ missing: [{ kind: 'symptom' }] })]) {
    setSyncSafety(paused);
    assert.ok(syncPause());
    assert.deepEqual([status(state), nextExercise(state, choice).targets, conditionalTargets(state, 'w1', DAY).targets], ['sync-wait', [], []]);
    for (const html of screens()) { assert.doesNotMatch(html, target); assert.match(html, /paused/i); }
  }
});

test('"Can I add a set?" gives no answer and adds nothing while paused, and waits for a disputed symptom', () => {
  const state = addTaper(emptyState()).state;
  for (const t of state.templates) state.assignments[t.day] = t.id;
  const { week } = muscleWeek(state, '2026-11-30', DAY), { lift } = checkAddSet(state, week, DAY);
  const answer = () => checkAddSet(state, week, DAY, lift.key).answer;
  setSyncSafety(info());
  assert.equal(answer(), 'yes');
  for (const [now, expected, words] of [[info({ lastSync: null }), 'sync', /No answer yet/],
    [info({ conflicts: [dispute('symptom', null, symptom(0))] }), 'wait', /Not now/]]) {
    setSyncSafety(now);
    const html = addSetView(state, week, DAY, lift.key);
    assert.equal(answer(), expected);
    assert.match(html, words);
    assert.doesNotMatch(html, /data-action="add-set"|undefined/);
    assert.throws(() => addOneSet(state, week, DAY, lift.key, { confirmed: true }), /can no longer be added/);
  }
  setSyncSafety(info({ lastSync: '2026-12-01T03:00:00.000Z' }));
  assert.match(addSetView(state, week, DAY, lift.key), /Not synced today/);
});

test('a stricter answer is never replaced by the sync message', () => {
  setSyncSafety(info({ lastSync: null }));
  assert.equal(status(ready({ templates: [workout('w1', 'Lower [PT Review]')] })), 'pt-review');
  assert.equal(status(ready({ symptomLogs: [...checks.slice(1), symptom(4, { timepoint: 'before', templateId: 'w1' })] })), 'symptom-review');
});

test('a disputed symptom entry counts as a concern, whichever device has it, and nothing is saved', () => {
  const state = ready(), copy = structuredClone(state), after = checks[1], worse = { ...after, severity: 5 };
  const later = symptom(3, { date: '2026-12-05' });
  for (const [conflict, saved] of [
    [dispute('symptom', after, worse), state],
    [dispute('symptom', worse, after), ready({ symptomLogs: [checks[0], worse, checks[2]] })],
    [dispute('symptom', after, { ...after, notes: 'Only the notes differ' }), state],
    [dispute('symptom', after, null), state],
    [dispute('symptom', null, after), ready({ symptomLogs: [checks[0], checks[2]] })],
    [dispute('symptom', null, later), state],
  ]) {
    setSyncSafety(info({ conflicts: [conflict] }));
    assert.equal(status(saved), 'symptom-review');
    assert.match(syncNotes().join(), /disagree about a symptom entry/);
  }
  setSyncSafety(info({ conflicts: [dispute('symptom', after, worse)] }));
  assert.ok(concerningSymptoms(state, 'w1', DAY));
  assert.deepEqual(state, copy);
  setSyncSafety(info());
  assert.equal(status(state), 'rep');
});

test('a disputed clearance leaves only that exercise not cleared', () => {
  const given = clearance('c1'), second = clearance('c2', { clearedBy: 'Another' }), revoked = { ...given, revokedDate: '2026-12-02' };
  const other = clearance('c3', { exerciseIndex: 1 });
  const rows = [1, 2, 3].map(n => set(n, { exerciseIndex: 1, exerciseName: 'Row', technique: 'controlled' }));
  const state = ready({ templates: [workout('w1', 'Lower [PT Review]')], logs: [...sets, ...rows], exerciseClearances: [given, other] });
  setSyncSafety(info());
  assert.equal(status(state), 'rep');
  for (const conflict of [dispute('clearance', given, revoked), dispute('clearance', given, null), dispute('clearance', null, second),
    { ...dispute('clearance', null, second), reason: 'An exercise can have only one unrevoked clearance.' }]) {
    setSyncSafety(info({ conflicts: [conflict] }));
    assert.equal(status(state), 'pt-review');
    assert.equal(nextExercise(state, { ...choice, exerciseIndex: 1 }).status, 'rep');
    assert.match(syncNotes().join(), /disagree about a clearance/);
  }
});

test('a device that has not synced today says so beside each target, but keeps the target', () => {
  setSyncSafety(info({ lastSync: '2026-12-01T03:00:00.000Z' }));
  const state = ready();
  assert.equal(status(state), 'rep');
  for (const html of [strengthNextSession(state, choice), strengthWorkoutDay(state, choice), strengthDashboard(state, 0, { today: NEXT })])
    assert.match(html, /Not synced today/);
  setSyncSafety(info());
  assert.doesNotMatch(strengthNextSession(state, choice), /sync-note/);
});

test('the weekly review flags a disputed symptom too', () => {
  const state = addTaper(emptyState()).state, [upper] = state.templates;
  state.logs = [set(1, { templateId: upper.id, exerciseName: upper.exercises[0].name })];
  state.symptomLogs = checks;
  const flags = () => Object.values(weeklyReview(state, '2026-11-30', '2026-12-06').spacing).flatMap(s => s.flags);
  setSyncSafety(info());
  assert.ok(!flags().includes('Review symptoms'));
  setSyncSafety(info({ conflicts: [dispute('symptom', checks[1], { ...checks[1], severity: 5 })] }));
  assert.ok(flags().includes('Review symptoms'));
});

test('targets on screen are drawn again only when an answer may change', () => {
  assert.equal(setSyncSafety(info({ lastSync: null })), true);
  assert.equal(setSyncSafety(info({ lastSync: null, busy: true })), false);
  assert.equal(setSyncSafety(info()), true);
  assert.equal(setSyncSafety(info({ conflicts: [dispute('set', set(1), set(1))] })), false);
  assert.equal(setSyncSafety(info({ conflicts: [dispute('symptom', checks[0], null)] })), true);
});

test('no screen asks the target rules directly, so none can skip these', () => {
  const folder = new URL('../preview-v101/', import.meta.url);
  for (const file of readdirSync(folder).filter(f => f.endsWith('.js') && !['strength-journey.js', 'sync-safety.js'].includes(f)))
    assert.doesNotMatch(readFileSync(new URL(file, folder), 'utf8'), /recommendNextExercise\(|import[^;]*recommendNextExercise/, file);
});
