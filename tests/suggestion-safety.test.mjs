import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendNextExercise } from '../preview-v101/strength-journey.js';
import { strengthNextSession, strengthWorkoutDay } from '../preview-v101/strength-journey-ui.js';

const exercise = {name:'Press', muscle:'Chest', sets:2, min:8, max:12, rest:90};
const entry = (date, timepoint='before', extra={}) => ({id:[date,timepoint,JSON.stringify(extra)].join(), date, timepoint, templateId:null,
  exerciseIndex:null, severity:0, tingling:false, numbness:false, functionChange:'none', location:'none', side:'none', notes:'', ...extra});
// Two clean top-of-range sessions on 1 and 8 December: normally earns more weight.
const build = (date, symptoms=[], reps=12) => ({
  version:1, assignments:{}, reminder:{hour:18,minute:30,lead:0}, progressionStepKg:2, metrics:[{date, recovery:5}],
  templates:[{id:'a',name:'Upper',day:0,exercises:[exercise,{...exercise,name:'Row'}]},{id:'b',name:'Lower',day:1,exercises:[exercise]}],
  logs:['2026-12-01','2026-12-08'].flatMap(d => [0,1].flatMap(e => [1,2].map(set => ({id:d+e+set, date:d, templateId:'a', exerciseIndex:e, set,
    kg:20, reps, rpe:7, rest:90, technique:'controlled'})))),
  symptomLogs:[...['2026-12-01','2026-12-08'].flatMap(d => ['before','after','next_day'].map(t => entry(d,t))), ...symptoms]
});
const plan = (date, symptoms, reps, exerciseIndex=0) => recommendNextExercise(build(date, symptoms, reps), {templateId:'a', exerciseIndex, date});

test('a clean recent history still earns more weight', () => {
  assert.equal(plan('2026-12-15').status, 'load');
  assert.equal(plan('2026-12-15', [entry('2026-12-15')]).status, 'load', 'a clear check today changes nothing');
});

test('any concerning symptom logged for the workout since the last session stops weight and rep suggestions', () => {
  for (const finding of [{severity:1}, {tingling:true}, {numbness:true}, {location:'foot'}, {functionChange:'new_weakness'}])
    for (const date of ['2026-12-09','2026-12-13','2026-12-15']) for (const reps of [10,12]) {
      const result = plan('2026-12-15', [entry(date,'before',{...finding,templateId:'a'})], reps);
      assert.equal(result.status, 'symptom-review', JSON.stringify([finding,date,reps]));
      assert.deepEqual(result.targets, []);
    }
  assert.match(plan('2026-12-15', [entry('2026-12-15','before',{severity:3,templateId:'a'})]).reason, /on this workout date/);
  assert.match(plan('2026-12-15', [entry('2026-12-13','before',{severity:3,templateId:'a'})]).reason, /on 2026-12-13/);
});

// Owner decision 2026-12-27 (B116).
const FINDINGS = [{severity:1}, {tingling:true}, {numbness:true}, {location:'foot'}, {functionChange:'new_weakness'}, {functionChange:'unsure'}];
const lift = (change, symptoms, {name = 'Upper', cleared = false} = {}) => {
  const state = build('2026-12-15', symptoms);
  Object.assign(state.templates[0], {name, exercises:[{...exercise, ...change}, state.templates[0].exercises[1]]});
  if (cleared) state.exerciseClearances = [{id:'c', templateId:'a', exerciseIndex:0, clearedDate:'2026-11-01', clearedBy:'Made up', notes:''}];
  return recommendNextExercise(state, {templateId:'a', exerciseIndex:0, date:'2026-12-15'});
};

test('a general symptom keeps upper-body targets and says so, on the last workout day and since', () => {
  for (const muscle of ['Chest','Back','Shoulders','Arms']) for (const finding of FINDINGS.slice(0,4))
    for (const date of ['2026-12-08','2026-12-09','2026-12-15']) {
      const result = lift({muscle}, [entry(date,'after_48h',finding)]);
      assert.equal(result.status, 'load', JSON.stringify([muscle,finding,date]));
      assert.match(result.reason, new RegExp('general symptom on ' + date + '[.] .*Stop if this lift'));
    }
  assert.doesNotMatch(plan('2026-12-15').reason, /general symptom/);
  assert.doesNotMatch(plan('2026-12-15', [entry('2026-12-04','before',{severity:4})]).reason, /general symptom/);
});

test('a general symptom still pauses lower-body, PT-review and unclear lifts', () => {
  const lifts = [...['Quads','Hamstrings','Glutes','Calves','Core','',undefined,'Something new'].map(muscle => [{muscle}]),
    ...['Romanian Deadlift','DB RDL','Good Morning','Back Extension','Farmer Carry'].map(name => [{name, muscle:'Back'}]),
    [{name:'Press [PT]'}, {cleared:true}], [{}, {name:'Upper [PT Review]', cleared:true}]];
  for (const [change, options] of lifts) {
    assert.equal(lift(change, [], options).status, 'load', 'gets a target without symptoms: ' + JSON.stringify([change, options]));
    for (const finding of FINDINGS) for (const date of ['2026-12-08','2026-12-09','2026-12-15']) {
      const result = lift(change, [entry(date,'after_48h',finding)], options);
      assert.deepEqual([result.status, result.targets], ['symptom-review', []], JSON.stringify([change,options,finding,date]));
    }
  }
});

test('a general symptom on the older of the two sessions follows the same rule', () => {
  const older = extra => [entry('2026-12-01','after_48h',extra)];
  for (const muscle of ['Chest','Back','Shoulders','Arms']) assert.equal(lift({muscle}, older({severity:1})).status, 'load', muscle);
  for (const [change, extra] of [[{muscle:'Quads'},{severity:1}], [{},{functionChange:'unsure'}], [{},{severity:1,templateId:'a'}]])
    assert.equal(lift(change, older(extra)).status, 'hold', JSON.stringify([change,extra]));
  assert.equal(lift({}, older({functionChange:'new_weakness'})).status, 'symptom-review', 'weakness stays open until the owner settles it');
});

test('weakness, a walking change or an unsure answer pauses every lift', () => {
  for (const functionChange of ['new_weakness','worse_weakness','walking_change','unsure'])
    for (const date of ['2026-12-08','2026-12-09','2026-12-15']) for (const muscle of ['Chest','Back','Shoulders','Arms','Quads'])
      assert.equal(lift({muscle}, [entry(date,'after_48h',{functionChange})]).status, 'symptom-review', functionChange + muscle + date);
});

test('entry scope is unchanged, and older or later symptoms do not count as recent', () => {
  const bad = {severity:4};
  assert.equal(plan('2026-12-15', [entry('2026-12-15','before',{...bad,templateId:'b'})]).status, 'load');
  const one = [entry('2026-12-15','before',{...bad,templateId:'a',exerciseIndex:1})];
  assert.equal(plan('2026-12-15', one).status, 'load');
  assert.equal(plan('2026-12-15', one, 12, 1).status, 'symptom-review');
  assert.equal(plan('2026-12-15', [entry('2026-12-15','before',{...bad,templateId:'a'})]).status, 'symptom-review');
  assert.equal(plan('2026-12-15', [entry('2026-12-04','before',bad)]).status, 'load');
  assert.equal(plan('2026-12-15', [entry('2026-12-16','before',bad)]).status, 'load');
});

test('day 21 may progress; day 22 and later never do, even across a new year', () => {
  for (const reps of [10,12]) {
    assert.equal(plan('2026-12-29', [], reps).status, reps === 12 ? 'load' : 'rep');
    for (const date of ['2026-12-30','2027-02-06','2027-06-08']) assert.equal(plan(date, [], reps).status, 'hold');
  }
  assert.match(plan('2026-12-30').reason, /22 days since this exercise[\s\S]*may be lighter/);
});

test('the screens show no target in either case', () => {
  for (const [date, symptoms] of [['2026-12-15',[entry('2026-12-15','before',{numbness:true,templateId:'a'})]], ['2027-01-20',[]]]) {
    const state = build(date, symptoms);
    assert.doesNotMatch(strengthNextSession(state, {templateId:'a', exerciseIndex:0, date}), /Increase weight|Add reps|>Suggested</);
    assert.doesNotMatch(strengthWorkoutDay(state, {templateId:'a', date}), /Possible/);
  }
});
