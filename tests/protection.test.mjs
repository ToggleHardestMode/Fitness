import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, validateBackup } from '../preview-v101/core.js';
import { requiresPtReview } from '../preview-v101/exercise-clearance.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { recommendNextExercise } from '../preview-v101/strength-journey.js';
import { createExerciseVersion } from '../preview-v101/template-version.js';
import { trainView } from '../preview-v101/train-view.js';
import * as journey from '../preview-v101/strength-journey.js';

const TODAY = '2026-12-28';
const exercise = (name, more = {}) => ({ name, muscle: 'Back', sets: 1, min: 8, max: 12, rest: 90, ...more });
const workout = (id, name, ...exercises) => ({ id, day: 0, name, exercises });
const set = (templateId, date, exerciseIndex = 0) => ({ id: `${templateId}-${date}-${exerciseIndex}`, date, templateId, exerciseIndex, exerciseName: 'Row',
  muscle: 'Back', set: 1, kg: 20, reps: 10, rpe: 7, rest: 90, notes: '', tempo: '', technique: 'controlled' });
let n = 0;
const symptom = (date, templateId, exerciseIndex, more = {}) => ({ id: `s${++n}`, date, timepoint: 'after', templateId, exerciseIndex, side: 'none',
  location: 'none', severity: 0, tingling: false, numbness: false, functionChange: 'none', notes: '', ...more });
const pain = (date, templateId, exerciseIndex = 0) => symptom(date, templateId, exerciseIndex, { severity: 6 });
const clean = (date, templateId) => ['before', 'after', 'next_day'].map((timepoint) => symptom(date, templateId, null, { timepoint }));
const link = (from, to) => ({ id: `${from}-${to}`, from: { templateId: from, exerciseIndex: 0 }, to: { templateId: to, exerciseIndex: 0 }, approvedDate: '2026-12-01' });
// Row in A, B and C; B is ready for one more rep.
const build = (change = {}) => {
  const state = { ...emptyState(), templates: [workout('a', 'V1 Upper', exercise('DB Row (SS1)'), exercise('Curl')), workout('b', 'V2 Upper', exercise('db row')), workout('c', 'V3 Upper', exercise('Cable row'))],
    logs: [set('a', '2026-12-21'), set('b', '2026-12-20')], symptomLogs: [...clean('2026-12-20', 'b'), ...(change.symptoms ?? [pain('2026-12-21', 'a')])],
    metrics: [{ date: TODAY, recovery: 4, weight: null, calories: null, protein: null, sleep: null }] };
  if (change.links) state.exerciseEquivalences = change.links;
  if (change.logs) state.logs.push(...change.logs);
  if (change.start) state.strengthJourneyStartDate = change.start;
  validateBackup(state);
  return state;
};
const plan = (state, templateId, date = TODAY) => recommendNextExercise(state, { templateId, exerciseIndex: 0, date });
const note = (state, templateId, date = TODAY) => journey.sameNameSymptom(state, { templateId, exerciseIndex: 0, date });

test('pain pauses a linked exercise in both directions and along a chain', () => {
  assert.equal(plan(build(), 'b').status, 'rep', 'not linked: the suggestion stays');
  for (const links of [[link('a', 'b')], [link('b', 'a')], [link('a', 'c'), link('b', 'c')], [link('a', 'c'), link('c', 'b')]]) {
    const paused = plan(build({ links }), 'b');
    assert.equal(paused.status, 'symptom-review');
    assert.deepEqual(paused.targets, []);
    assert.match(paused.symptomPause, /2026-12-21.*linked.*DB Row.*V1 Upper/);
    assert.equal(plan(build({ links }), 'c').status, links.length === 1 ? 'no-history' : 'symptom-review');
  }
});

test('a whole-workout entry follows a link, another exercise’s entry does not', () => {
  const links = [link('a', 'b')];
  assert.equal(plan(build({ links, symptoms: [pain('2026-12-21', 'a', null)] }), 'b').status, 'symptom-review');
  assert.equal(plan(build({ links, symptoms: [pain('2026-12-21', 'a', 1)] }), 'b').status, 'rep');
  assert.equal(plan(build({ links, symptoms: [symptom('2026-12-21', 'a', 0)] }), 'b').status, 'rep', 'no concern, no pause');
});

test('a linked pause ends after a newer session of either exercise', () => {
  const links = [link('a', 'b')], after = (templateId) => plan(build({ links, logs: [set(templateId, '2026-12-23')] }), 'b').status;
  assert.equal(after('b'), 'hold', 'its own newer session has no symptom checks yet');
  assert.equal(after('a'), 'rep');
  assert.equal(plan(build({ links, logs: [set('a', '2026-12-23')], symptoms: [pain('2026-12-21', 'a'), pain('2026-12-23', 'a')] }), 'b').status, 'symptom-review');
});

test('a later Day 1 does not remove a pause', () => {
  const old = { symptoms: [pain('2026-12-10', 'c')], logs: [set('c', '2026-12-10')] };
  assert.equal(plan(build(old), 'c').status, 'symptom-review');
  assert.equal(plan(build({ ...old, start: '2026-12-12' }), 'c').status, 'symptom-review');
  assert.equal(plan(build({ symptoms: [], logs: [set('c', '2026-12-10')], start: '2026-12-12' }), 'c').status, 'no-history');
});

test('the same name without a link gets one quiet line and keeps its suggestion', () => {
  assert.deepEqual(note(build(), 'b'), { date: '2026-12-21', workout: 'V1 Upper', whole: false });
  assert.deepEqual(note(build({ symptoms: [pain('2026-12-21', 'a', null)] }), 'b'), { date: '2026-12-21', workout: 'V1 Upper', whole: true });
  assert.equal(note(build(), 'c'), null, 'another name');
  assert.equal(note(build({ symptoms: [symptom('2026-12-21', 'a', 0)] }), 'b'), null, 'no concern');
  assert.equal(note(build({ links: [link('a', 'b')] }), 'b'), null, 'linked: it is paused instead');
  assert.equal(note(build({ logs: [set('b', '2026-12-23')] }), 'b'), null, 'a newer session of the exercise');
  assert.ok(note(build(), 'b', '2027-01-11'));
  assert.equal(note(build(), 'b', '2027-01-12'), null, 'after 21 days');
  assert.equal(note(build(), 'b', '2026-12-20'), null, 'not before it happened');
});

test('no pause ever becomes shorter, and without links or a Day 1 nothing changes', () => {
  let seed = 7;
  const pick = (max) => (seed = (seed * 48271) % 2147483647) % max, day = () => `2026-12-${String(1 + pick(28)).padStart(2, '0')}`;
  // The rule before this change, for a loaded upper-body exercise and entries tied to a workout.
  const before = (state, id) => {
    const last = state.logs.filter((l) => l.templateId === id && l.date < TODAY && l.date >= (state.strengthJourneyStartDate ?? '')).map((l) => l.date).sort().at(-1);
    return state.symptomLogs.some((s) => s.severity && s.templateId === id && s.exerciseIndex !== 1 && s.date <= TODAY &&
      (last ? s.date >= last : Date.parse(TODAY) - Date.parse(s.date) <= 7 * 86400000));
  };
  let linkedOnly = 0;
  for (let i = 0; i < 4000; i++) {
    const ids = ['a', 'b', 'c'], unique = (list, key) => [...new Map(list.map((x) => [key(x), x])).values()];
    const state = build({ symptoms: [] });
    state.logs = unique(Array.from({ length: pick(6) }, () => set(ids[pick(3)], day())), (l) => l.id);
    state.symptomLogs = unique(Array.from({ length: pick(5) }, () => pain(day(), ids[pick(3)], [0, null][pick(2)])), (s) => [s.date, s.templateId, s.exerciseIndex].join());
    if (pick(3) === 0) state.strengthJourneyStartDate = day();
    const plain = !state.strengthJourneyStartDate;
    if (pick(2)) state.exerciseEquivalences = [link('a', 'b')];
    for (const id of ids) {
      const now = Boolean(plan(state, id).symptomPause), was = before(state, id);
      if (was) assert.ok(now, JSON.stringify(state));
      if (plain && !state.exerciseEquivalences) assert.equal(now, was);
      if (plain && now && !was) linkedOnly++;
    }
  }
  assert.ok(linkedOnly > 50);
});

const copy = (state, templateId, index, change) => {
  const e = state.templates.find((t) => t.id === templateId).exercises[index];
  const fields = Object.fromEntries(['name', 'muscle', 'sets', 'min', 'max', 'rest', 'sourceNote'].map((key) => [key, String(e[key] ?? '')]));
  return createExerciseVersion(state, templateId, index, { ...fields, ...change }, () => 'copy').template;
};

test('a customized copy keeps its PT label', () => {
  const state = { ...emptyState(), templates: [workout('a', 'Upper', exercise('Row [PT Review]'), exercise('Curl')),
    workout('b', 'Upper pulling with chest support and light arms [PT]', exercise('Row')), workout('c', 'Upper', exercise('Row', { sourceNote: 'See [PT Review] first' })),
    workout('d', 'Upper', exercise(`${'x'.repeat(67)} [PT Review]`)), workout('e', 'Upper', exercise('Row'))] };
  const renamed = copy(state, 'a', 0, { name: 'Row', sourceNote: 'New movement' });
  assert.equal(renamed.exercises[0].name, 'Row [PT Review]');
  assert.ok(!requiresPtReview(renamed, renamed.exercises[1]), 'only the marked exercise');
  const long = copy(state, 'b', 0, { rest: '100' });
  assert.ok(requiresPtReview(long) && /\[PT Review\] · Custom 1$/.test(long.name) && long.name.length <= 60, long.name);
  assert.ok(requiresPtReview({}, copy(state, 'c', 0, { sourceNote: 'New cue' }).exercises[0]));
  const full = copy(state, 'd', 0, { name: 'y'.repeat(80), sourceNote: 'New movement' }).exercises[0].name;
  assert.ok(full.length <= 80 && full.endsWith('y [PT Review]'), full);
  assert.ok(!requiresPtReview(copy(state, 'e', 0, { rest: '100' }), exercise('Row')), 'no label appears by itself');
});

test('every built-in exercise keeps its protection when it is customized and renamed', () => {
  const state = addTaper(emptyState()).state;
  let marked = 0;
  for (const t of state.templates) t.exercises.forEach((e, index) => {
    const was = requiresPtReview(t, e), change = e.repUnit ? { rest: '77' } : { name: 'Renamed', sourceNote: 'New movement' }, out = copy(state, t.id, index, change);
    if (was) { marked++; assert.ok(requiresPtReview(out, out.exercises[index]), e.name); }
  });
  assert.ok(marked >= 10);
});

test('a PT label in an exercise note counts', () => {
  assert.ok(requiresPtReview({ name: 'Upper' }, exercise('Row', { sourceNote: '[PT Review] needs clearance first' })));
  assert.ok(!requiresPtReview({ name: 'Upper' }, exercise('Row', { sourceNote: 'Keep the chest supported' })));
});

test('Train shows the quiet line and the link panel says that pain is shared', () => {
  const helpers = { shellHeading: () => '', heading: () => '', today: () => TODAY, nice: (d) => d, isPTReview: () => false, fmt: String, rangeSummary: () => '8–12' };
  const show = (state) => trainView(state, { workout: state.templates[1], selected: 'b', activeDate: TODAY, day: 0, chosenExercise: 0, focusMode: false, focusSet: 0 }, helpers);
  const html = show(build());
  assert.equal(html.match(/id="same-name-symptom"/g)?.length, 1);
  assert.match(html, /You logged a symptom for this exercise on 2026-12-21, in V1 Upper\./);
  assert.match(html, /Pain logged for one linked exercise also pauses the other/);
  assert.doesNotMatch(show(build({ links: [link('a', 'b')] })), /same-name-symptom/);
});
