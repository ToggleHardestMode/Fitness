import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, validateBackup, addWorkouts } from '../preview-v101/core.js';
import { addTaper, mappedMoves, taperMoves, taperDays, volume, regions } from '../preview-v101/v-taper.js';
import { v103Templates } from '../preview-v101/v103-data.js';
import { impactTable, taperPlan } from '../preview-v101/v-taper-plan.js';
import { recommendNextExercise } from '../preview-v101/strength-journey.js';

test('starter import is append-only, unassigned and repeatable across backup restore', () => {
  const state = addWorkouts(emptyState(), v103Templates(), true).state;
  state.logs.push({id:'synthetic', date:'2026-11-02', templateId:state.templates[0].id,
    exerciseIndex:0, set:1, kg:12, reps:8});
  const before = structuredClone(state);
  const {state:next, added} = addTaper(state);
  assert.equal(added, 4);
  assert.deepEqual(state, before);
  assert.deepEqual({...next, templates:next.templates.slice(0,4)}, before);
  const restored = validateBackup(JSON.parse(JSON.stringify(next)));
  assert.deepEqual(addTaper(restored), {state:next, added:0, skipped:4});
  assert.doesNotMatch(taperPlan(restored), /data-action="vt-add"/);
  const custom = {...restored.templates.at(-1), sourceVersion:'Custom'};
  assert.equal(mappedMoves(custom), undefined);
  restored.templates.at(-1).requiresClinicalReview = false;
  assert.throws(() => addTaper(restored), /metadata/);
});

test('51 starter sets preserve exercise order, rests, timed holds and PT review', () => {
  const state = addTaper(emptyState()).state;
  assert.deepEqual(state.assignments, {});
  assert.deepEqual(state.templates.map(t => [t.day, t.exercises.length,
    t.exercises.reduce((n, e) => n + e.sets, 0)]), [[0,9,16],[1,5,10],[3,9,16],[4,5,9]]);
  const [a, lower, b, friday] = state.templates;
  assert.match(a.exercises[0].name, /pull toward hips/);
  assert.match(b.exercises[0].name, /upper ribs/);
  assert.deepEqual(a.exercises.map(e => e.rest), [150,180,120,150,120,90,90,120,120]);
  assert.deepEqual(b.exercises.map(e => e.rest), [120,180,150,150,120,90,90,120,120]);
  assert.equal(lower.exercises.some(e => /slider|dead bug/i.test(e.name)), false);
  assert.equal(friday.exercises.at(-1).repUnit, 'seconds_per_side');
  assert.deepEqual(taperDays.map(d => d.moves.reduce((n, m) => n + m.ceiling, 0)), [20,14,20,11]);
  for (const t of [lower, friday]) {
    assert.equal(t.requiresClinicalReview, true);
    assert.match(t.name, /\[PT Review\]/);
    assert.equal(recommendNextExercise(state, {templateId:t.id, exerciseIndex:0, date:'2026-11-03'}).status, 'pt-review');
  }
});

test('all 13 start and ceiling estimates count a unilateral set once and secondary work at half', () => {
  const counts = key => volume(taperMoves.map(move => ({move, count:move[key]})));
  const start = counts('sets'), max = counts('ceiling');
  assert.deepEqual(regions.map(r => start[r].direct), [8,4,4,4,6,2,2,2,6,2,4,4,3]);
  assert.deepEqual(regions.map(r => start[r].indirect), [0,4,4,1,0,3,6,4,0,0,4,0,0]);
  assert.deepEqual(regions.map(r => max[r].total), [10,9,9,8,8,6,9,8,6,6,10,6,3]);
  assert.match(impactTable(0), /Lats 8 → 9 · Upper Back 8 → 8.5 · Rear Delts 8 → 8.5 · Biceps 8 → 8.5/);
  assert.throws(() => impactTable(2), /ceiling/);
  assert.match(impactTable(), /51 starting sets/);
});
