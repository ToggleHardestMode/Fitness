import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorkouts, emptyState } from '../preview-v101/core.js';
import { addTaper, mappedMoves, taperDays, volume } from '../preview-v101/v-taper.js';
import { v103Templates } from '../preview-v101/v103-data.js';
import { muscleWeek } from '../preview-v101/muscle-stats.js';
import { addSetLifts, addSetView, checkAddSet } from '../preview-v101/add-set.js';

const TODAY = '2026-12-25';
const build = () => {
  const s = addTaper(emptyState()).state;
  for (const t of s.templates) s.assignments[t.day] = t.id;
  return s;
};
const weekOf = s => muscleWeek(s, '2026-12-21', TODAY).week;
const check = (s, key) => checkAddSet(s, weekOf(s), TODAY, key);
const text = s => addSetView(s, weekOf(s), TODAY).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
const clear = {timepoint:'after', side:'none', location:'none', severity:0, tingling:false, numbness:false, functionChange:'none'};

test('every answer matches the plan recounted with the extra set, and PT-review lifts are never offered', () => {
  const s = build(), before = structuredClone(s), lifts = addSetLifts(s);
  assert.equal(lifts.length, 18);
  const upper = taperDays.filter(d => !d.pt).flatMap(d => d.moves);
  assert.deepEqual(lifts.map(l => l.name), upper.map(m => m.name));
  assert.doesNotMatch(addSetView(s, weekOf(s), TODAY), /squat|hip thrust|calf|hamstring|undefined|NaN|style=/i);
  const answers = {};
  for (const l of lifts) {
    const r = check(s, l.key), all = s.templates.flatMap(t => mappedMoves(t).map(move => ({move, count:move.sets})));
    const again = volume([...all, {move:l.move, count:1}]);
    assert.equal(r.answer, l.move.sets < l.move.ceiling ? 'yes' : 'no', l.name);
    for (const e of r.effects) {
      assert.equal(e.after, again[e.region].total, l.name + ' ' + e.region);
      if (r.answer === 'yes') assert.ok(e.after <= e.limit);
    }
    answers[r.answer] = (answers[r.answer] || 0) + 1;
  }
  assert.deepEqual(answers, {yes:7, no:11});
  assert.deepEqual(s, before);
});

test('it uses current sets, counts a workout scheduled twice, and says what Train can hold', () => {
  const s = build(), id = s.templates[0].id;
  assert.match(text(s), /Yes, you can add 1 set You do 2 sets on Mon\. Your plan allows up to 3\./);
  assert.match(text(s), /Train holds 2 sets for this lift, so FitnessPilot can’t save or count an extra one yet/);
  assert.match(text(s), /Biceps Also working 8 sets a week becomes 8\.5 \. Limit: 9\./);
  s.activeSets = {[id + '|2']:1};
  const pulldown = check(s, id + '|2');
  assert.deepEqual([pulldown.answer, pulldown.lift.now], ['yes', 1], 'below the planned sets there is room');
  s.assignments[2] = id;
  const row = check(s, id + '|0');
  assert.deepEqual(row.lift.days, [0, 2]);
  assert.deepEqual(row.effects.map(e => e.add), [2, 1, 1, 1]);
  assert.equal(check(s, 'gone|9').lift.key, id + '|0');
});

test('recent symptoms of concern pause the answer; older or clear ones do not', () => {
  const at = (date, change, templateId) => {
    const s = build();
    s.symptomLogs = [{...clear, id:'x', date, templateId:templateId === 'other' ? s.templates[1].id : null, exerciseIndex:null, ...change}];
    return check(s).answer;
  };
  assert.equal(at(TODAY, {severity:4}), 'wait');
  assert.equal(at('2026-12-19', {numbness:true}), 'wait');
  assert.equal(at('2026-12-18', {severity:4}), 'yes');
  assert.equal(at(TODAY, {}), 'yes');
  assert.equal(at(TODAY, {severity:4}, 'other'), 'wait', 'symptoms from another workout pause it too');
  const s = build();
  s.symptomLogs = [{...clear, id:'x', date:TODAY, templateId:null, exerciseIndex:null, severity:3}];
  assert.match(text(s), /Not now Symptoms of concern/);
  assert.doesNotMatch(text(s), /becomes|Yes/);
});

test('without an unedited V10.4 schedule it explains that there are no limits', () => {
  const mixed = addWorkouts(build(), v103Templates(), false).state;
  mixed.assignments[5] = mixed.templates[4].id;
  const edited = build();
  edited.templates[0].exercises[0].sets = 3;
  for (const s of [mixed, edited, emptyState()]) assert.match(text(s), /only when every workout on your weekly schedule is an unedited V10\.4 workout/);
  const lower = build();
  delete lower.assignments[0]; delete lower.assignments[3];
  assert.match(text(lower), /only workouts marked for PT review/);
});
