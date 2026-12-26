import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorkouts, emptyState, parseWorkouts } from '../preview-v101/core.js';
import { addTaper, mappedMoves, taperCsv, taperLabel } from '../preview-v101/v-taper.js';
import { v103Templates } from '../preview-v101/v103-data.js';
import { v103OverlapPanel } from '../preview-v101/v102-overlap-ui.js';
import { returnStagePanel } from '../preview-v101/return-training-ui.js';
import { generateOneSetCoverage } from '../preview-v101/return-coverage.js';

const taper = () => addTaper(emptyState()).state;

test('the V10.4 file imports as the same exercises, sets, reps, rest, units and PT review', () => {
  const pick = t => [t.day, t.name, !!t.requiresClinicalReview, t.exercises.map(e =>
    [e.name.replace(' (seconds/side)', ''), e.muscle, e.sets, e.min, e.max, e.rest, e.repUnit, e.sourceNote])];
  assert.deepEqual(parseWorkouts(taperCsv()).map(pick), taper().templates.map(pick));
  assert.equal(parseWorkouts(taperCsv()).flatMap(t => t.exercises).reduce((n,e) => n + e.sets, 0), 51);
});

test('the version is named only while the schedule uses it', () => {
  const s = taper();
  assert.equal(taperLabel(s), 'V-taper');
  s.assignments[0] = s.templates[0].id;
  assert.equal(taperLabel(s), 'V10.4 V-taper');
  s.templates[0].exercises[0].sets = 5;
  assert.equal(mappedMoves(s.templates[0]), undefined);
  assert.equal(taperLabel(s), 'V-taper');
});

test('an older overlap panel shows only when scheduled or logged that week', () => {
  const {state:s} = addWorkouts(taper(), v103Templates(), false), old = s.templates[4], monday = '2026-10-26';
  assert.equal(v103OverlapPanel(s, monday), '');
  s.logs = [{id:'a', date:'2026-10-27', templateId:old.id, exerciseIndex:0, set:1, kg:20, reps:10, rpe:8, rest:90}];
  assert.match(v103OverlapPanel(s, monday), /V10\.3 muscle overlap/);
  assert.equal(v103OverlapPanel(s, '2026-11-02'), '');
  s.assignments[0] = old.id;
  assert.match(v103OverlapPanel(s, '2026-11-02'), /V10\.3 muscle overlap/);
});

test('the Coverage-First figures quoted for V10.4 are the real ones', () => {
  const plan = generateOneSetCoverage(taper().templates);
  assert.deepEqual(plan.workouts.map(w => w.exercises.length), [9, 9]);
  assert.ok(returnStagePanel(emptyState()).includes(`across ${plan.full} upper-body sets make this ${plan.planned}/${plan.full} (${plan.percentage}%)`));
});
