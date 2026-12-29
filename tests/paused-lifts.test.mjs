import assert from 'node:assert/strict';
import test from 'node:test';
import { addDays, emptyState } from '../preview-v101/core.js';
import { dashboardView } from '../preview-v101/dashboard-view.js';
import { recordSaveLabel } from '../preview-v101/focus-quick-entry.js';
import { nextFocusStep, resumeFocusStep } from '../preview-v101/focus-mode.js';
import { homeView } from '../preview-v101/home-view.js';
import { recommendNextExercise } from '../preview-v101/strength-journey.js';
import { isPaused, nextExercise, offeredExercises, setSyncSafety } from '../preview-v101/sync-safety.js';
import { trainView } from '../preview-v101/train-view.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { weekTab } from '../preview-v101/week-view.js';

const date = '2026-12-28', before = '2026-12-21';
const exercise = (name, more = {}) => ({ name, muscle: 'Back', sets: 2, min: 8, max: 12, rest: 90, ...more });
const build = (...exercises) => ({ ...emptyState(), templates: [{ id: 't', name: 'Upper', day: 0, exercises }], assignments: { 0: 't' } });
const row = (exerciseIndex, set, day = before) => ({ id: `synthetic-${exerciseIndex}-${set}-${day}`, date: day, templateId: 't', exerciseIndex,
  exerciseName: 'x', muscle: 'Back', set, kg: 15, reps: 10, rpe: 7, rest: 90, notes: '', tempo: '', technique: 'controlled' });
const symptom = (more = {}) => ({ id: 'synthetic-symptom', date, timepoint: 'general', templateId: null, exerciseIndex: null, side: 'right',
  location: 'none', severity: 0, tingling: false, numbness: false, functionChange: 'none', notes: '', ...more });
const helpers = { today: () => date, nice: d => d, fmt: String, rangeSummary: () => '8–12', isPTReview: () => false, shellHeading: () => '' };
const train = (state, selection = {}) => trainView(state, { workout: state.templates[0], selected: 't', activeDate: date, day: 0, chosenExercise: 0, focusMode: true, focusSet: 0, ...selection }, helpers);
const home = state => homeView(state, {}, helpers, { getItem: () => null });
const status = (state, exerciseIndex = 0) => recommendNextExercise(state, { templateId: 't', exerciseIndex, date }).status;
const box = (html, name) => new RegExp(`name="${name}"[^>]* value="([^"]*)"`).exec(html)[1];
const weak = symptom({ functionChange: 'new_weakness' });

test('a lift without history is paused by the same symptoms as one with history, for seven days', () => {
  const own = { templateId: 't', exerciseIndex: 0, severity: 3, location: 'thigh' }, cases = [
    [symptom(own), true], [symptom({ ...own, exerciseIndex: 1 }), false], [symptom({ ...own, exerciseIndex: null }), true],
    [symptom({ severity: 3, location: 'thigh' }), false], [symptom({ functionChange: 'unsure' }), true], [weak, true], [symptom(), false]];
  for (const logs of [[], [row(0, 1), row(0, 2)]]) for (const [entry, paused] of cases) {
    const state = { ...build(exercise('Row'), exercise('Curl')), logs, symptomLogs: [entry] };
    assert.equal(status(state) === 'symptom-review', paused, JSON.stringify([logs.length, entry]));
  }
  const aged = days => status({ ...build(exercise('Row')), symptomLogs: [symptom({ ...own, date: addDays(date, -days) })] });
  assert.deepEqual([0, 7, 8, -1].map(aged), ['symptom-review', 'symptom-review', 'no-history', 'no-history']);
  const lower = { ...build(exercise('Squat', { muscle: 'Quads' })), symptomLogs: [symptom({ severity: 2, location: 'thigh' })] };
  assert.equal(status(lower), 'symptom-review', 'a general symptom pauses a lower-body lift');
});

test('a paused lift gets no linked starting weight', () => {
  const state = { ...build(exercise('Row')), symptomLogs: [symptom({ templateId: 't', exerciseIndex: 0, severity: 3, location: 'thigh' })] };
  state.templates.push({ id: 'old', name: 'Old', day: 0, exercises: [exercise('Row')] });
  state.logs = [{ ...row(0, 1), templateId: 'old' }];
  state.exerciseEquivalences = [{ id: 'e', from: { templateId: 'old', exerciseIndex: 0 }, to: { templateId: 't', exerciseIndex: 0 }, approvedDate: before }];
  assert.equal(recommendNextExercise({ ...state, symptomLogs: [] }, { templateId: 't', exerciseIndex: 0, date }).reference.kg, 15);
  const plan = recommendNextExercise(state, { templateId: 't', exerciseIndex: 0, date });
  assert.equal(plan.status, 'symptom-review');
  assert.equal(plan.reference, undefined);
  assert.doesNotMatch(plan.reason, /trial weight/);
});

test('Train shows earlier numbers of a paused lift as text only, and saved numbers stay editable', () => {
  const state = { ...build(exercise('Row')), logs: [row(0, 1), row(0, 2)] };
  assert.deepEqual([box(train(state), 'kg0'), box(train(state), 'reps0')], ['15', '10']);
  assert.match(train(state), />Save 15 kg × 10 · controlled form</);
  state.symptomLogs = [weak];
  const html = train(state);
  assert.deepEqual([box(html, 'kg0'), box(html, 'reps0')], ['', '']);
  assert.match(html, /data-record="true">Record a set you did · controlled form</);
  assert.match(html, /Previous: 15 kg × 10 reps \(2026-12-21\)\. For reference only\./);
  const table = train(state, { focusMode: false });
  assert.deepEqual([box(table, 'kg1'), box(table, 'reps1')], ['', '']);
  assert.match(table, /Last · 15 kg × 10/);
  state.logs.push({ ...row(0, 1, date), kg: 12 });
  assert.equal(box(train(state), 'kg0'), '12');
  assert.match(train(state), />Save 12 kg × 10 · controlled form</);
  assert.equal(box(train(state, { focusSet: 1 }), 'kg1'), '');
  assert.doesNotMatch(train(state, { focusSet: 1 }), /Copy saved set/);
  assert.equal(recordSaveLabel('15', '10'), 'Record a set you did · 15 kg × 10 · controlled form');
  assert.equal(recordSaveLabel('15', ''), 'Record a set you did · controlled form');
});

test('[PT Review] starts empty until a clearance is recorded, and again after it is revoked', () => {
  const state = { ...build(exercise('Squat [PT Review]')), logs: [row(0, 1)] };
  assert.equal(box(train(state), 'kg0'), '');
  const clearance = { id: 'c', templateId: 't', exerciseIndex: 0, clearedDate: before, clearedBy: 'Synthetic', note: '', recordedAt: before };
  state.exerciseClearances = [clearance];
  assert.equal(box(train(state), 'kg0'), '15');
  state.exerciseClearances = [{ ...clearance, revokedDate: date }];
  assert.equal(box(train(state), 'kg0'), '');
  assert.match(home(state), /Start in Focus Mode/, 'the label alone does not change Home');
});

test('a timed hold keeps its own answer but is not offered while weakness pauses every lift', () => {
  const state = { ...build(exercise('Pallof hold', { repUnit: 'seconds_per_side' })), symptomLogs: [weak] };
  const plan = nextExercise(state, { templateId: 't', exerciseIndex: 0, date });
  assert.equal(plan.status, 'timed');
  assert.ok(isPaused(plan));
  assert.match(train(state), /Every lift stays paused/);
  assert.match(home(state), /Every lift today is paused/);
});

test('Focus Mode offers lifts that are not paused, in order', () => {
  const state = { ...build(exercise('Row (SS1)'), exercise('Press (SS1)'), exercise('Curl')), symptomLogs: [symptom({ templateId: 't', exerciseIndex: 0, severity: 3, location: 'thigh' })] };
  const offered = offeredExercises(state, state.templates[0], date);
  assert.deepEqual(offered.map(e => e.sets), [0, 2, 2]);
  assert.deepEqual(resumeFocusStep([], date, 't', offered), { exercise: 1, set: 0 });
  const logs = [1, 2].flatMap(set => [row(1, set, date), row(2, set, date)]);
  assert.equal(nextFocusStep(logs, date, 't', offered, 2, 1), null, 'a paused lift is never announced as next');
});

test('Home says how many lifts are paused and offers Focus Mode only while one is not', () => {
  const state = build(exercise('Row'), exercise('Curl'));
  assert.doesNotMatch(home(state), /paused/);
  state.symptomLogs = [symptom({ templateId: 't', exerciseIndex: 0, severity: 3, location: 'thigh' })];
  assert.match(home(state), /1 of 2 lifts is paused[\s\S]*Start in Focus Mode/);
  state.logs = [row(1, 1, date), row(1, 2, date)];
  assert.match(home(state), /Every lift left today is paused[\s\S]*data-focus="false"[^>]*>Open workout</);
  assert.doesNotMatch(home(state), /in Focus Mode/);
  state.templates[0].name = 'Lower [PT Review]';
  state.symptomLogs = [weak];
  assert.doesNotMatch(home(state), /in Focus Mode/, 'also when every lift is marked [PT Review]');
});

test('Home names no muscles to train, and the weekly report has no start button or milestone, during a pause', () => {
  const { state } = addTaper(emptyState());
  state.assignments = Object.fromEntries(state.templates.map(t => [t.day, t.id]));
  state.logs = [{ ...row(0, 1), templateId: state.templates[0].id }];
  const report = () => dashboardView(state, { selectedWeekStart: '', strengthJourneyIndex: 0 }, helpers, { getItem: () => null });
  assert.match(home(state), /workout trains/);
  assert.match(report(), /Start workout[\s\S]*Next milestone/);
  state.symptomLogs = [weak];
  assert.doesNotMatch(home(state), /workout trains/);
  assert.match(report(), /Open workout/);
  assert.doesNotMatch(report(), /Start workout|Next milestone/);
});

test('Week hides the next milestone during a pause, also when an earlier week is open', () => {
  const state = { ...build(exercise('Row')), logs: [row(0, 1), row(0, 2)] };
  const week = selectedWeekStart => weekTab(state, { selectedWeekStart, statsViews: {} }, helpers);
  assert.match(week(''), /23 sets until 25/);
  state.symptomLogs = [weak];
  for (const monday of ['', before]) {
    assert.match(week(monday), /All-time sets<\/h2><p class="wk-num">2</);
    assert.doesNotMatch(week(monday), /until 25/);
  }
});

test('Week is also paused by an older symptom of a timed hold', () => {
  const state = { ...build(exercise('Pallof hold', { repUnit: 'seconds_per_side' })), logs: [row(0, 1, '2026-12-14'), row(0, 2, '2026-12-14')] };
  const week = () => weekTab(state, { selectedWeekStart: '', statsViews: {} }, helpers);
  assert.match(week(), /23 sets until 25/);
  state.symptomLogs = [symptom({ date: '2026-12-16', templateId: 't', exerciseIndex: 0, severity: 3, location: 'thigh' })];
  assert.doesNotMatch(week(), /until 25| to go/);
});

test('a disagreement between devices pauses the same way', () => {
  const state = build(exercise('Row')), ok = symptom(), clash = { kind: 'symptom', local: ok, server: weak };
  try {
    setSyncSafety({ known: true, connected: true, lastSync: date + 'T09:00:00Z', missing: [], conflicts: [clash] });
    state.symptomLogs = [ok];
    assert.ok(isPaused(nextExercise(state, { templateId: 't', exerciseIndex: 0, date })));
    assert.match(home(state), /Every lift today is paused/);
  } finally { setSyncSafety(null); }
});
