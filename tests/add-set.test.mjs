import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorkouts, emptyState, parseWorkouts, recordSets, validateBackup } from '../preview-v101/core.js';
import { addTaper, mappedMoves, notInstalled, restoreTaper, taperCsv, taperDays, volume } from '../preview-v101/v-taper.js';
import { v103Templates } from '../preview-v101/v103-data.js';
import { muscleWeek } from '../preview-v101/muscle-stats.js';
import { addOneSet, addSetLifts, addSetView, checkAddSet } from '../preview-v101/add-set.js';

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

test('it uses current sets, counts a workout scheduled twice, and offers the next set', () => {
  const s = build(), id = s.templates[0].id;
  assert.match(text(s), /Yes, you can add 1 set You do 2 sets on Mon\. Your plan allows up to 3\./);
  assert.match(text(s), /Add set 3 to Train/);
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
  for (const date of ['2026-12-18', '2026-09-01'])
    assert.equal(at(date, {functionChange:'new_weakness'}, 'other'), 'wait', 'weakness pauses it until it is settled');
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
  edited.templates[0].exercises[0].sets = 4;
  for (const s of [mixed, edited, emptyState()]) assert.match(text(s), /only when every workout on your weekly schedule is an unedited V10\.4 workout/);
  const lower = build();
  delete lower.assignments[0]; delete lower.assignments[3];
  assert.match(text(lower), /only workouts marked for PT review/);
});

const add = (s, key) => addOneSet(s, weekOf(s), TODAY, key, {confirmed:true});
test('every lift with room goes up to its limit, keeps its details and limits, and stops there', () => {
  let s = build(), added = 0;
  const limits = JSON.stringify(checkAddSet(s, weekOf(s), TODAY).effects.map(e => e.limit));
  for (const {key} of addSetLifts(s)) while (check(s, key).answer === 'yes') {
    const before = structuredClone(s), was = check(s, key), next = add(s, key);
    assert.deepEqual(s, before, 'the input is not changed');
    s = next; added++;
    const now = check(s, key);
    assert.equal(now.lift.now, was.lift.now + 1);
    assert.deepEqual(now.effects.map(e => e.total), was.effects.map(e => e.after), 'Stats counts the extra set');
  }
  assert.equal(added, 8);
  assert.equal(JSON.stringify(checkAddSet(s, weekOf(s), TODAY).effects.map(e => e.limit)), limits);
  assert.ok(s.templates.every(mappedMoves));
  for (const {key} of addSetLifts(s)) assert.throws(() => add(s, key), /no longer be added/);
  assert.doesNotMatch(text(s), /to Train/);
  assert.deepEqual(validateBackup(JSON.parse(JSON.stringify(s))), s);
  assert.equal(addTaper(s).added, 0);
  assert.equal(notInstalled(s, restoreTaper(parseWorkouts(taperCsv()))).length, 0, 'importing the file adds no second copy');
});

test('an extra set can be saved and counted; earlier sets stay; lowering keeps it', () => {
  const s = build(), id = s.templates[0].id, row = {date:'2026-12-21', templateId:id, exerciseIndex:0};
  const done = {completed:true, kg:20, reps:10, rpe:8, rest:150};
  const first = recordSets(s, {...row, entries:[done, done]}).state, more = add(first, id + '|0');
  assert.deepEqual(more.logs, first.logs);
  const saved = recordSets(more, {...row, entries:[{completed:false}, {completed:false}, done]}).state;
  assert.equal(weekOf(saved).actual.Lats.direct, 3);
  const lower = {...saved, activeSets:{[id + '|0']:2}};
  assert.equal(validateBackup(lower).logs.length, 3);
  assert.equal(weekOf(lower).actual.Lats.direct, 3);
  const again = add(lower, id + '|0');
  assert.equal(again.activeSets, undefined);
  assert.equal(again.templates[0].exercises[0].sets, 3, 'going back up reuses the saved set');
});

test('no set is added without a yes, a confirmation and a known lift; PT and over-limit workouts stay out', () => {
  const s = build(), id = s.templates[0].id;
  assert.throws(() => addOneSet(s, weekOf(s), TODAY, id + '|0'), /confirmation/);
  for (const key of [id + '|2', 'gone|9', s.templates[1].id + '|0']) assert.throws(() => add(s, key), /no longer be added/);
  s.symptomLogs = [{...clear, id:'x', date:TODAY, templateId:null, exerciseIndex:null, severity:3}];
  assert.throws(() => add(s, id + '|0'), /no longer be added/);
  for (const [t, i, sets] of [[0, 0, 1], [0, 0, 4], [1, 3, 3], [2, 5, 5]]) {
    const other = build();
    other.templates[t].exercises[i].sets = sets;
    assert.equal(mappedMoves(other.templates[t]), undefined);
  }
});
