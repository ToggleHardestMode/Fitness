import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, addWorkouts, parseWorkouts, validateBackup } from '../preview-v101/core.js';
import { V102_CSV, V102_VERSION } from '../preview-v101/v102-data.js';
import { v103Templates } from '../preview-v101/v103-data.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { weeklyReview } from '../preview-v101/taper-review.js';
import { taperReview } from '../preview-v101/taper-review-ui.js';

const monday = '2026-11-16', sunday = '2026-11-22';
const build = () => {
  const {state} = addTaper(emptyState());
  for (const t of state.templates) state.assignments[t.day] = t.id;
  return state;
};
const entry = (t, date, set, extra={}) => ({id:date + '-' + set, date, templateId:t.id, exerciseIndex:0, set,
  kg:12, reps:10, rpe:8, rest:150, technique:'controlled', ...extra});
const report = s => weeklyReview(s, monday, sunday);

test('active assignments, moved days, duplicates, warmups and missed work stay distinct', () => {
  const s = build(), [a,,b] = s.templates;
  assert.equal(report(s).plannedCount, 51);
  s.assignments = {0:a.id, 6:b.id};
  s.activeSets = {[a.id + '|0']:1};
  s.logs = [entry(a,'2026-11-15',1),entry(a,monday,1),entry(a,monday,1),
    entry(b,'2026-11-18',2),entry(a,monday,2,{kind:'warmup'}),entry(a,monday,3),entry(b,'2026-11-23',1)];
  const before = structuredClone(s), r = report(s);
  assert.deepEqual([r.plannedCount, r.loggedCount, r.planned.Lats.direct], [31,2,7]);
  assert.deepEqual(r.actual['Upper Back'], {direct:1, indirect:0.5, total:1.5});
  assert.equal(r.actual['Rear Delts'].total, 1);
  assert.equal(r.spacing.Lats.adjacent, true);
  assert.ok(r.spacing.Lats.flags.includes('Trained on consecutive days'));
  assert.deepEqual([r.spacing.Lats.shortest,r.spacing.Lats.age], [1,6]);
  assert.equal(r.spacing['Rear Delts'].age, 4);
  assert.equal(weeklyReview(s,monday,monday).loggedCount, 1);
  assert.deepEqual(s, before);
});

test('mixed schedules use their own coefficients, excluding unrecognized versions', () => {
  const s = build(), old = v103Templates()[0];
  const older = {...parseWorkouts(V102_CSV)[0],sourceVersion:V102_VERSION};
  const {state} = addWorkouts(s, [older, old, {...old, name:'Synthetic', sourceVersion:'Custom'}]);
  const [a,b,c] = state.templates.slice(-3);
  state.assignments = {0:a.id,2:b.id,4:c.id};
  state.logs = [entry(a,monday,1),entry(b,monday,1),entry(c,monday,1)];
  const r = report(state);
  assert.equal(r.plannedCount, 34);
  assert.equal(r.loggedCount, 2);
  assert.deepEqual([r.excludedPlan, r.excludedLogs], [17,1]);
  assert.equal(r.actual.Chest.direct, 2);
});

test('muscle review distinguishes missing feedback, effort, PT and scoped symptoms', () => {
  const s = build(), [a,lower] = s.templates;
  s.logs = [entry(a,monday,1,{rpe:9}), entry(a,monday,2,{exerciseIndex:1}), entry(lower,monday,1)];
  s.metrics = [{date:sunday,recovery:3}];
  s.symptomLogs = [{date:monday, templateId:a.id, exerciseIndex:0, severity:1}];
  const r = report(s);
  assert.equal(r.recovery,3);
  assert.deepEqual(r.spacing['Rear Delts'].flags, ['Review symptoms','High effort or form issue']);
  assert.deepEqual(r.spacing.Chest.flags, ['Journal incomplete']);
  assert.ok(r.spacing.Quads.flags.includes('PT review'));
  assert.equal(r.spacing.Calves.age, null);
  assert.equal(weeklyReview(s,monday,monday).recovery, null);
});

function three() {
  const s = build();
  s.logs = ['2026-11-02','2026-11-09',monday].flatMap(d => [1,2].map(i => entry(s.templates[0],d,i)));
  return validateBackup(s);
}
test('only comparable sessions can flag a flat trend, and improving effort counts', () => {
  const state = three();
  const status = s => report(s).trends[0].status;
  assert.equal(status(state), 'flat');
  assert.deepEqual(report(state).trends[0].basis, {kg:12,rest:150,sets:2});
  for (const [change,expected] of [[{rpe:7},'progress'], [{reps:11},'progress'], [{reps:9},'decline'],
    [{rpe:null},'different'], [{rest:90},'different'], [{kg:14},'different'], [{technique:''},'different']]) {
    const s = three();
    Object.assign(s.logs.at(-1),change);
    assert.equal(status(s),expected);
  }
  const s = three();
  s.logs.splice(2,1);
  assert.equal(status(s),'different');
  s.strengthJourneyStartDate = '2026-11-03';
  assert.equal(status(s),'history');
  const top = three();
  top.logs.forEach(row => { row.reps = 12; });
  assert.equal(status(top),'top');
  const concern = three();
  concern.symptomLogs = [{date:monday, templateId:null, severity:1}];
  assert.equal(status(concern),'review');
});

test('review is opt-in, escaped, read-only and excludes future weeks', () => {
  assert.equal(taperReview(emptyState(),monday,sunday),'');
  const s = three();
  s.templates[1].name = '<img onerror=x>';
  s.logs.push(entry(s.templates[1],monday,1));
  const before = structuredClone(s);
  const html = taperReview(s,monday,sunday);
  assert.match(html,/Possible plateau/);
  assert.match(html,/&lt;img onerror=x&gt;/);
  assert.doesNotMatch(html,/<img|<form|<button/);
  assert.doesNotMatch(taperReview(s,'2026-11-23',sunday),/Possible plateau/);
  assert.deepEqual(s,before);
});
