import assert from 'node:assert/strict';
import test from 'node:test';
import { activeExercises } from '../preview-v101/active-sets.js';
import { emptyState } from '../preview-v101/core.js';
import { nextFocusStep, resumeFocusStep } from '../preview-v101/focus-mode.js';
import { workoutProgress } from '../preview-v101/home-view.js';
import { trainView } from '../preview-v101/train-view.js';
import { weekSummary } from '../preview-v101/week-summary.js';

const date = '2026-12-28', exercise = (name, sets) => ({ name, muscle: 'Back', sets, min: 8, max: 12, rest: 90 });
const build = (...exercises) => ({ ...emptyState(), templates: [{ id: 't', name: 'Upper', day: 0, exercises }], assignments: { 0: 't' } });
const row = (exerciseIndex, set) => ({ id: `synthetic-${exerciseIndex}-${set}`, date, templateId: 't', exerciseIndex, exerciseName: 'x', muscle: 'Back', set,
  kg: 20, reps: 10, rpe: 7, rest: 90, notes: '', tempo: '', technique: 'controlled' });
const train = (state, selection = {}) => trainView(state, { workout: state.templates[0], selected: 't', activeDate: date, day: 0, chosenExercise: 0, focusMode: true, focusSet: 0, ...selection },
  { today: () => date, nice: d => d, fmt: String, rangeSummary: () => '8–12', isPTReview: () => false });
const steps = state => { const t = state.templates[0]; return [state.logs, date, 't', activeExercises(state, t)]; };

test('Focus Mode moves on after the active sets, also between superset partners', () => {
  const state = { ...build(exercise('Row (SS1)', 3), exercise('Press (SS1)', 2), exercise('Curl', 2)), activeSets: { 't|0': 1, 't|2': 1 } };
  const seen = [];
  for (let step = resumeFocusStep(...steps(state)); step; step = nextFocusStep(...steps(state), step.exercise, step.set)) {
    seen.push([step.exercise, step.set]);
    state.logs = [...state.logs, row(step.exercise, step.set + 1)];
    assert.ok(seen.length < 9);
  }
  assert.deepEqual(seen, [[0, 0], [1, 0], [1, 1], [2, 0]]);
  delete state.activeSets;
  assert.deepEqual(resumeFocusStep(...steps(state)), { exercise: 0, set: 1 }, 'raising the count brings the rest back');
});

test('an extra set never stands in for a skipped one, and every screen gives the same count', () => {
  const state = { ...build(exercise('Row', 2), exercise('Curl', 1)), activeSets: { 't|0': 1 }, logs: [row(0, 2), row(1, 1)] };
  assert.deepEqual(resumeFocusStep(...steps(state)), { exercise: 0, set: 0 });
  assert.match(train(state), /1 \/ 2 sets logged · 1 extra<[\s\S]*Finish workout/);
  assert.match(train(state), /<b>0\/1<\/b>/);
  state.logs = [row(0, 1), row(1, 1)];
  assert.equal(resumeFocusStep(...steps(state)), null);
  assert.match(train(state), /2 \/ 2 sets logged<[\s\S]*data-progress-percent="100"[\s\S]*See results/);
  assert.deepEqual(workoutProgress(state, state.templates[0], date), { expected: 2, done: 2 });
  const week = weekSummary(state, date, date);
  assert.deepEqual([week.done, week.planned], [2, 2]);
});

test('an extra set stays possible and is labelled', () => {
  const state = { ...build(exercise('Row', 2)), activeSets: { 't|0': 1 } };
  assert.match(train(state), /Set 1 of 1<[\s\S]*data-focus-set="1" type="button" >Extra set →/);
  assert.match(train(state, { focusSet: 1 }), /Extra set · 2 of 2 planned</);
  assert.equal(train(state, { focusMode: false }).match(/name="done\d"/g).length, 2);
  assert.equal(train(state, { focusMode: false }).match(/Extra set · not one of your active sets/g).length, 1);
  assert.doesNotMatch(train(build(exercise('Row', 2))) + train(build(exercise('Row', 2)), { focusMode: false }), /Extra set/);
});
