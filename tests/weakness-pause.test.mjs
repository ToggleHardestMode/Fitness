import test from 'node:test';
import assert from 'node:assert/strict';
import { recommendNextExercise } from '../preview-v101/strength-journey.js';
import { openWeakness, settledNote, SERIOUS_CHANGES } from '../preview-v101/symptom-journal.js';
import { symptomPanel } from '../preview-v101/symptom-ui.js';
import { carefulState, setSyncSafety } from '../preview-v101/sync-safety.js';

const entry = (date, extra = {}) => ({id:date + JSON.stringify(extra), date, timepoint:'after', templateId:null, exerciseIndex:null, side:'none',
  location:'none', severity:0, tingling:false, numbness:false, functionChange:'none', notes:'', ...extra});
const weak = (extra = {}) => entry('2026-12-02', {functionChange:'new_weakness', ...extra});
const settled = (date, extra = {}) => entry(date, {notes:'Better now. ' + settledNote('2026-12-02'), ...extra});
const checks = date => ['before','after','next_day'].map(timepoint => entry(date, {timepoint, templateId:'a'}));
const build = symptomLogs => ({version:1, assignments:{}, metrics:[{date:'2026-12-15', recovery:5}], symptomLogs,
  templates:['a','b'].map(id => ({id, name:'Upper ' + id, exercises:[{name:'Press', muscle:'Chest', sets:1, min:8, max:12, rest:90}]})),
  logs:['2026-12-01','2026-12-08'].map(date => ({id:date, date, templateId:'a', exerciseIndex:0, set:1, kg:20, reps:10, rpe:7, technique:'controlled'}))});
const plan = (symptoms, date = '2026-12-15') =>
  recommendNextExercise(build([...checks('2026-12-01'), ...checks('2026-12-08'), ...symptoms]), {templateId:'a', exerciseIndex:0, date});

test('without weakness the same records earn a target', () => assert.equal(plan([]).status, 'rep'));

test('weakness or a walking change outlasts newer sessions and their clear checks', () => {
  for (const functionChange of SERIOUS_CHANGES) for (const date of ['2026-12-15','2027-03-01']) {
    const result = plan([weak({functionChange})], date);
    assert.deepEqual([result.status, result.targets], ['symptom-review', []], functionChange + date);
    assert.match(result.reason, /2026-12-02.*prompt medical assessment.*No change noticed/);
  }
});

test('it pauses every lift, even when logged for another workout or exercise', () => {
  for (const scope of [{templateId:'a'}, {templateId:'b'}, {templateId:'b', exerciseIndex:0}])
    assert.equal(plan([weak(scope)]).status, 'symptom-review', JSON.stringify(scope));
});

test('only a confirmed later general entry with no change settles it', () => {
  const settle = extra => plan([weak(), settled('2026-12-10', extra)]).status;
  assert.equal(settle({}), 'rep');
  assert.equal(settle({notes:''}), 'symptom-review', 'an ordinary general check does not settle it');
  assert.equal(settle({templateId:'a', timepoint:'after_48h'}), 'symptom-review', 'a workout check does not settle it');
  assert.equal(settle({functionChange:'unsure'}), 'symptom-review');
  assert.equal(plan([weak(), settled('2026-12-02', {timepoint:'next_day'})]).status, 'symptom-review', 'the same day does not settle it');
  assert.equal(plan([weak(), settled('2026-12-20')]).status, 'symptom-review', 'a later entry does not reach back');
  assert.equal(plan([weak(), settled('2026-12-10'), entry('2026-12-12', {functionChange:'worse_weakness', templateId:'b'})]).status, 'symptom-review');
});

test('after settling, the first session back repeats the last one and never increases', () => {
  for (const date of ['2026-12-08', '2026-12-09']) for (const scope of [{}, {templateId:'a'}, {templateId:'b'}]) {
    const late = entry(date, {functionChange:'new_weakness', timepoint:'after_48h', ...scope});
    const done = entry('2026-12-12', {notes:settledNote(date)});
    assert.equal(plan([late]).status, 'symptom-review');
    const back = plan([late, done]);
    assert.deepEqual([back.status, back.targets], ['hold', [{set:1, kg:20, reps:10}]], date + JSON.stringify(scope));
    assert.match(back.reason, /first session back repeats/);
    assert.doesNotMatch(back.reason, /general symptom/);
  }
});

test('settling weakness does not settle anything else in that entry', () => {
  const late = entry('2026-12-09', {functionChange:'new_weakness', templateId:'a', severity:3});
  assert.equal(plan([late, entry('2026-12-12', {notes:settledNote('2026-12-09')})]).status, 'symptom-review');
});

test('weakness added after a newer check, or arriving by sync, is not settled by it', () => {
  for (const logs of [[entry('2026-12-10'), weak()], [weak(), entry('2026-12-10')]]) assert.equal(plan(logs).status, 'symptom-review');
  const newer = entry('2026-12-05', {functionChange:'walking_change'});
  assert.equal(plan([weak(), settled('2026-12-10'), newer]).status, 'symptom-review', 'a confirmation covers only what it names');
});

test('a disagreement between devices that hides weakness here still counts as open', () => {
  const here = entry('2026-12-02');
  try {
    setSyncSafety({known:true, connected:true, lastSync:'2026-12-15T00:00:00Z', missing:[],
      conflicts:[{kind:'symptom', local:here, server:{...here, functionChange:'new_weakness'}}]});
    assert.equal(openWeakness(carefulState({symptomLogs:[here]}), '2026-12-15'), '2026-12-02');
  } finally { setSyncSafety(null); }
});

test('it is not open before its date', () => {
  assert.equal(openWeakness({symptomLogs:[weak()]}, '2026-12-01'), null);
  assert.equal(openWeakness({}, '2026-12-01'), null);
});

test('a settling entry the two devices disagree about does not count', () => {
  const done = settled('2026-12-10');
  try {
    setSyncSafety({known:true, connected:true, lastSync:'2026-12-15T00:00:00Z', missing:[],
      conflicts:[{kind:'symptom', local:done, server:{...done, functionChange:'unsure'}}]});
    assert.equal(openWeakness(carefulState({symptomLogs:[weak(), done]}), '2026-12-15'), '2026-12-02');
  } finally { setSyncSafety(null); }
});

test('the journal no longer claims to be private to this device', () => {
  const html = symptomPanel('2026-12-15', build([]), 'a');
  assert.doesNotMatch(html, /private on this device/i);
  assert.match(html, /Syncs if sync is on/);
});
