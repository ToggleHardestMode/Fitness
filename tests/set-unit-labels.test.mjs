import test from 'node:test';
import assert from 'node:assert/strict';
import { countLabel, isPerDumbbell, weightLabel } from '../preview-v101/set-units.js';
import { trainView } from '../preview-v101/train-view.js';
import { workoutLogbookCsv, workoutLogbookHtml } from '../preview-v101/workout-logbook.js';

// Synthetic data only.
const exercises = [
  { name: 'Synthetic DB Press', muscle: 'Chest', sets: 2, min: 8, max: 12, rest: 90 },
  { name: 'Synthetic Pulldown', muscle: 'Back', sets: 1, min: 8, max: 12, rest: 90,
    equipment: 'Cable weight stack; log kg shown on stack' },
  { name: 'Synthetic Goblet Squat', muscle: 'Quads', sets: 1, min: 8, max: 12, rest: 90,
    equipment: 'Adjustable dumbbells; kg per dumbbell' },
  { name: 'Synthetic Hold (seconds/side)', muscle: 'Core', sets: 1, min: 15, max: 30, rest: 60,
    repUnit: 'seconds_per_side' }
];
const state = () => ({
  templates: [{ id: 'syn', name: 'Synthetic Upper', day: 1, exercises: structuredClone(exercises) }],
  assignments: {}, metrics: [], symptomLogs: [],
  logs: [
    { id: 'a', date: '2026-12-20', templateId: 'syn', exerciseIndex: 0, set: 1, kg: 12, reps: 10, rpe: 7 },
    { id: 'b', date: '2026-12-20', templateId: 'syn', exerciseIndex: 1, set: 1, kg: 40, reps: 9, rpe: 7 },
    { id: 'c', date: '2026-12-20', templateId: 'syn', exerciseIndex: 3, set: 1, kg: 0, reps: 20, rpe: null }
  ]
});
const helpers = {
  fmt: n => String(n), nice: d => d, today: () => '2026-12-27', isPTReview: () => false,
  rangeSummary: ex => `${ex.sets} × ${ex.min}–${ex.max}`
};
const render = (s, chosenExercise, focusMode = false) => trainView(s, {
  workout: s.templates[0], activeDate: '2026-12-27', selected: 'syn', day: 1,
  chosenExercise, focusMode, focusSet: 0
}, helpers);

test('weight basis and count come from the exercise definition', () => {
  assert.equal(weightLabel(exercises[0]), 'kg per dumbbell');
  assert.equal(weightLabel(exercises[1]), 'kg total');
  assert.equal(weightLabel(exercises[2]), 'kg per dumbbell');
  assert.equal(weightLabel(exercises[3]), 'kg total');
  assert.equal(weightLabel({ name: 'Dumbbell Curl' }), 'kg per dumbbell');
  assert.equal(weightLabel({ name: 'Leg Press' }), 'kg total');
  assert.equal(isPerDumbbell({ name: 'Feedback Row' }), false, 'DB must be a whole word');
  assert.equal(countLabel(exercises[0]), 'reps');
  assert.equal(countLabel(exercises[3]), 'seconds per side');
});

test('Train shows the weight and count labels in the set headers and inputs', () => {
  const s = state(), before = structuredClone(s);
  const db = render(s, 0);
  assert.match(db, /<span class="micro">KG PER DUMBBELL<\/span><span class="micro">REPS<\/span>/);
  assert.match(db, /aria-label="Set 1 kg per dumbbell"/);
  assert.match(db, /Last · 12 kg per dumbbell × 10 reps/);
  const cable = render(s, 1);
  assert.match(cable, /<span class="micro">KG TOTAL<\/span><span class="micro">REPS<\/span>/);
  const hold = render(s, 3);
  assert.match(hold, /<span class="micro">KG TOTAL<\/span><span class="micro">SECONDS PER SIDE<\/span>/);
  assert.match(hold, /aria-label="Set 1 seconds per side"/);
  assert.match(render(s, 0, true), /Previous: 12 kg per dumbbell × 10 reps/);
  assert.deepEqual(s, before, 'rendering never changes saved records');
});

test('logbook rows name the weight basis and seconds per side', () => {
  const html = workoutLogbookHtml(state());
  assert.ok(html.includes('12 kg per dumbbell × 10 reps'));
  assert.ok(html.includes('40 kg total × 9 reps'));
  assert.ok(html.includes('0 kg total × 20 seconds per side'));
});

test('logbook CSV keeps its existing columns and adds a weight basis column', () => {
  const s = state(), before = structuredClone(s);
  const [header, ...rows] = workoutLogbookCsv(s).replace('\uFEFF', '').trim().split('\r\n');
  assert.equal(header, ['Date', 'Workout', 'Source version', 'Exercise', 'Set', 'Weight kg',
    'Reps or seconds per side', 'Unit', 'RPE', 'Working set', 'Notes', 'Weight basis'].map(h => `"${h}"`).join(','));
  assert.ok(rows[0].endsWith('"kg per dumbbell"'));
  assert.ok(rows[1].endsWith('"kg total"'));
  assert.ok(rows[2].includes('"seconds/side"') && rows[2].endsWith('"kg total"'));
  assert.deepEqual(s, before);
});
