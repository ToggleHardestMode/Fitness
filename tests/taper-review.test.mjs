import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyState, addWorkouts, parseWorkouts, validateBackup } from '../preview-v101/core.js';
import { V102_CSV, V102_VERSION } from '../preview-v101/v102-data.js';
import { v103Templates } from '../preview-v101/v103-data.js';
import { addTaper } from '../preview-v101/v-taper.js';
import { weeklyGrade, weeklyReview } from '../preview-v101/taper-review.js';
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

test('direct comparison waits for elapsed days and counts moved sessions without counting assists twice', () => {
  const s = build(), [a] = s.templates;
  s.activeSets = {[a.id + '|0']:1};
  s.logs = [entry(a, monday, 1), entry(a, monday, 1), entry(a, monday, 2, {kind:'warmup'}),
    entry(a,'2026-11-17',1,{exerciseIndex:2}), entry(a,'2026-11-17',2,{exerciseIndex:2})];
  const onMonday = weeklyReview(s, monday, monday);
  assert.equal(onMonday.through, null);
  assert.equal(onMonday.balance.Lats.due, 0);
  assert.equal(onMonday.balance['Upper Back'].status, 'assists');
  assert.equal(onMonday.balance.Lats.sources.filter(row => row.logged.length).length, 1);
  const tuesday = weeklyReview(s, monday, '2026-11-17');
  assert.equal(tuesday.through, monday);
  assert.equal(tuesday.balance.Lats.due, 3);
  assert.equal(tuesday.balance.Lats.status, 'within');
  assert.equal(tuesday.balance['Upper Back'].status, 'below');
  assert.deepEqual(tuesday.actual['Upper Back'], {direct:0, indirect:0.5, total:0.5});
  const row = tuesday.balance['Upper Back'].sources.find(r => r.logged.length);
  assert.equal(row.direct, false);
  assert.deepEqual(row.planned, [{day:'Mon',count:1}]);
  assert.deepEqual(row.logged, [{day:'Mon',count:1}]);
  assert.equal(weeklyReview(s, monday, '2026-11-19').balance.Lats.due, 3);
  assert.equal(weeklyReview(s, monday, '2026-11-20').balance.Lats.due, 7);
});

test('planned wrap and closest logged dates include assists but exclude same-day duplicates', () => {
  const s = build(), [a,,b] = s.templates;
  s.assignments = {0:a.id, 6:b.id};
  s.logs = [entry(b,'2026-11-15',1),entry(a,monday,1),entry(a,monday,2),
    entry(a,'2026-11-18',1),entry(a,'2026-11-23',1)];
  const w = weeklyReview(s, monday, '2026-11-23');
  const back = w.spacing['Upper Back'];
  assert.deepEqual(back.weekdays, ['Mon','Sun']);
  assert.equal(back.plannedGap, 1);
  assert.equal(back.shortest, 1);
  assert.deepEqual(back.closest, ['2026-11-15',monday]);
  assert.equal(w.spacing.Lats.shortest, 2);
  assert.equal(w.spacing.Quads.plannedGap, null);
  assert.equal(w.through, sunday);
  assert.equal(w.balance.Lats.due, 8);
  assert.deepEqual(w.balance['Upper Back'].sources.find(row => row.logged.length).logged,
    [{day:'Mon',count:2},{day:'Wed',count:1}]);
  assert.equal(w.actual['Upper Back'].indirect, 1.5);
});

test('assist volume cannot fill a direct gap, and unscheduled work is separate from exceeding a plan', () => {
  const s = build(), [a] = s.templates;
  s.assignments = {0:a.id};
  s.logs = [monday,'2026-11-17','2026-11-18','2026-11-19'].flatMap(date =>
    [1,2].map(set => entry(a,date,set)));
  const w = report(s);
  assert.equal(w.actual['Upper Back'].total, w.planned['Upper Back'].total);
  assert.equal(w.balance['Upper Back'].status, 'below');
  assert.equal(w.balance.Lats.status, 'above');
  assert.equal(w.spacing.Lats.plannedGap, 7);
  s.assignments = {};
  assert.equal(report(s).balance.Lats.status, 'unscheduled');
  const html = taperReview(s, monday, sunday);
  assert.match(html, /No mapped schedule/);
  assert.doesNotMatch(html, /Below plan through|Above the weekly direct plan|Direct work below the starter/);
});

test('exercise sources reconcile to mapped totals for all 13 muscles across plan versions', () => {
  const s = build();
  const {state} = addWorkouts(s, [v103Templates()[0]]);
  state.assignments[2] = state.templates.at(-1).id;
  for (const t of state.templates) {
    t.exercises.forEach((e, exerciseIndex) => state.logs.push(entry(t,monday,1,{exerciseIndex})));
  }
  const before = structuredClone(state), w = report(state);
  assert.equal(Object.keys(w.balance).length, 13);
  for (const [muscle, {sources}] of Object.entries(w.balance)) {
    for (const [field, expected] of [['planned',w.planned], ['logged',w.actual]]) {
      const total = sources.flatMap(r => r[field].map(day => day.count * (r.direct ? 1 : 0.5)))
        .reduce((a,b) => a + b, 0);
      assert.equal(total, expected[muscle].total, muscle);
    }
  }
  assert.deepEqual(state,before);
});

const followingMonday = '2026-11-23';
function upperWeek(second = '2026-11-19') {
  const s = build(), [a,,b] = s.templates;
  s.assignments = {0:a.id, 3:b.id};
  s.symptomLogs = [];
  for (const [t,date] of [[a,monday],[b,second]]) {
    t.exercises.forEach((e,exerciseIndex) => {
      for (let n = 1; n <= e.sets; n++)
        s.logs.push(entry(t,date,n,{id:'lift-' + s.logs.length, exerciseIndex, reps:e.min}));
    });
    for (const timepoint of ['before','after','next_day'])
      s.symptomLogs.push({id:date + timepoint, date, timepoint, templateId:t.id, exerciseIndex:null,
        severity:0, tingling:false, numbness:false, location:'none', functionChange:'none', side:'none', notes:''});
  }
  return validateBackup(s);
}
const grade = (s, region = 'Lats') => weeklyGrade(weeklyReview(s,monday,followingMonday), region);

test('grades use only completed weeks and omit non-applicable assists', () => {
  const s = upperWeek(), before = structuredClone(s);
  assert.equal(weeklyGrade(report(s),'Lats').label, 'In progress');
  assert.equal(grade(s).score, '3/3');
  assert.equal(grade(s,'Upper Back').score, '4/4');
  assert.equal(grade(s,'Rear Delts').label, 'Excellent');
  assert.equal(grade(s,'Core').label, 'No target');
  const html = taperReview(s,monday,followingMonday);
  assert.match(html,/Excellent · 4\/4/);
  assert.match(html,/How grades work/);
  assert.deepEqual(s,before);
});

test('missing reverse flies affect direct and assisted work separately', () => {
  const s = upperWeek();
  s.logs = s.logs.filter(row => row.date !== monday || row.exerciseIndex !== 6);
  const rear = grade(s,'Rear Delts'), back = grade(s,'Upper Back');
  assert.equal(rear.label, 'Review');
  assert.equal(rear.score, '3/4');
  assert.match(rear.checks[0].detail,/reverse fly.*0 of 2/);
  assert.equal(back.label, 'Good');
  assert.equal(back.score, '3/4');
  assert.equal(back.checks[1].pass, false);
  assert.equal(grade(s).label, 'Excellent');
});

test('extra work cannot replace a missing lift, even at the same direct set total', () => {
  const s = upperWeek();
  const missing = s.logs.find(row => row.date === monday && row.exerciseIndex === 2);
  Object.assign(missing, {date:'2026-11-19', exerciseIndex:0, reps:10});
  const w = weeklyReview(s,monday,followingMonday);
  assert.equal(w.actual.Lats.direct, w.planned.Lats.direct);
  assert.equal(weeklyGrade(w,'Lats').checks[0].pass, false);
});

test('actual spacing compares moved dates and includes the prior Sunday', () => {
  assert.equal(grade(upperWeek('2026-11-20')).label, 'Excellent');
  for (const day of ['2026-11-17','2026-11-18']) {
    const result = grade(upperWeek(day));
    assert.equal(result.label,'Good');
    assert.equal(result.checks.find(c => c.name === 'Spacing').pass,false);
  }
  const s = upperWeek();
  s.logs.push(entry(s.templates[0],'2026-11-15',1));
  assert.equal(grade(s).score,'2/3');
});

test('unknowns and review flags never become passing grades', () => {
  for (const change of [s => {s.logs[0].rpe = null;}, s => {delete s.logs[0].technique;},
    s => s.symptomLogs.pop()]) {
    const s = upperWeek();
    change(s);
    assert.equal(grade(s).label,'Incomplete');
    assert.equal(grade(s).score,null);
  }
  for (const change of [{reps:1},{rpe:9},{technique:'unstable'},{difficulty:'too_hard'}]) {
    const s = upperWeek();
    Object.assign(s.logs[0],change);
    assert.equal(grade(s).label,'Review');
    assert.equal(grade(s).score,'2/3');
  }
  const s = upperWeek();
  s.symptomLogs[0].severity = 1;
  assert.equal(grade(s).label,'Review');
  assert.equal(grade(s).score,null);
  const lower = build();
  lower.logs = [entry(lower.templates[1],monday,1)];
  assert.equal(grade(lower,'Quads').label,'Review');
  assert.equal(grade(lower,'Quads').score,null);
  assert.equal(grade(build()).label,'No logs');
  const partial = upperWeek();
  partial.templates[2].name = 'Unmapped copy';
  assert.equal(grade(partial).label,'Partial data');
  assert.equal(grade(partial).score,null);
});
